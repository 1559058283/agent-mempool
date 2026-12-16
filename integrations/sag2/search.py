"""Official SAG2 traversal with a local or Jev scorer and an optional private FTS cache."""
import asyncio
import aiohttp
import hashlib
import fcntl
import sqlite3
from contextlib import closing
from contextlib import AsyncExitStack
import json
import os
import sys
import tempfile
from pathlib import Path

root = Path(sys.executable).parents[2]
sys.path.insert(0, str(root / 'scripts'))
from sag2 import CorpusIndex, search_sag2, tokenize, JevClient


class LocalEvidence:
    async def score(self, query, pool, evidence):
        terms = set(tokenize(query))
        # Reward links to passages grounded in the question.
        anchors = set()
        for row in evidence:
            words = set(tokenize(row['content']))
            if words & terms:
                anchors.update(words - terms)
        out = []
        for row in pool:
            words = set(tokenize(row['title'] + ' ' + row['content']))
            direct = len(words & terms) / max(1, len(terms))
            bridges = min(3, len(words & anchors))
            score = direct + 0.1 * bridges + 0.01 * row['fusion_score']
            link = next((line for line in row['content'].splitlines()
                         if (set(tokenize(line)) & (terms if direct else anchors))), '')
            out.append(dict(row, jev_score=score, matched_line=link))
        return out, dict(requests=0, judgments=len(out), input_tokens=0, output_tokens=0, batches=[])


def jev(session):
    cache = root / 'tokenizer'
    name = hashlib.sha1(b'https://openaipublic.blob.core.windows.net/encodings/o200k_base.tiktoken').hexdigest()
    if hashlib.sha256((cache / name).read_bytes()).hexdigest() != '446a9538cb6c348e3516120d7c08b09f57c36495e2acfffe59a5bf8b0cfb1a2d':
        raise ValueError('tokenizer')
    os.environ['TIKTOKEN_CACHE_DIR'] = str(cache)
    port = os.environ.get('MEMPOOL_JEV_PORT')
    endpoint = f'http://127.0.0.1:{int(port)}/v1' if port else 'https://api.zleap.com/v1'
    return JevClient(session, endpoint, os.environ['MEMPOOL_JEV_MODEL'],
                     'local' if port else os.environ['ZLEAP_API_KEY'])


def sync_documents(db, corpus, wanted):
    """Keep document IDs stable, translating them back to this request's positions."""
    from sag2 import _prepare_index_document, DEFAULT_CHUNK_CHARS, compact_json, utf16_length
    ids = dict(db.execute('SELECT digest,id FROM manifest'))
    if ids.keys() == wanted.keys():
        return {ids[key]: pos for key, pos in wanted.items()}
    with db:
        for key in ids.keys() - wanted.keys():
            doc = (ids[key],)
            db.execute('DELETE FROM chunk_fts WHERE rowid IN (SELECT id FROM chunks WHERE document_id=?)', doc)
            db.execute('DELETE FROM chunks WHERE document_id=?', doc)
            db.execute('DELETE FROM manifest WHERE id=?', doc)
        for key, pos in wanted.items():
            if key in ids:
                continue
            doc = db.execute('INSERT INTO manifest(digest) VALUES(?)', (key,)).lastrowid
            ids[key] = doc
            _, title, _, source, indexed, groups = _prepare_index_document(
                (doc - 1, corpus[pos], DEFAULT_CHUNK_CHARS))
            for chunk, heading, tokens in groups:
                body = chunk['content']
                # Traversal reads chunk content and spans. Do not repeat the whole transcript per chunk.
                row = db.execute('INSERT INTO chunks VALUES(NULL,?,?,?,?,?,?,?,?)',
                    (doc, title, chunk['heading'], body, '', compact_json(chunk['spans']),
                     utf16_length(body), source)).lastrowid
                db.execute('INSERT INTO chunk_fts(rowid,title,heading,body) VALUES(?,?,?,?)',
                           (row, indexed, heading, tokens))
        # Recompute the official corpus-wide statistics only when the set changed.
        db.execute('DELETE FROM index_statistics')
    return {ids[key]: pos for key, pos in wanted.items()}


def persistent(path, corpus, rebuild=False):
    import sag2
    version = hashlib.sha256(b'mempool-2' + Path(sag2.__file__).read_bytes()
                             + Path(sag2.__file__).with_name('chunking.py').read_bytes()).hexdigest()
    wanted = {}
    for i, item in enumerate(corpus):
        title, body = item['title'].strip(), item['text']
        if not title or not body.strip():
            raise ValueError('empty document')
        wanted.setdefault(hashlib.sha256((title + '\n' + body).encode()).digest(), i)
    if not rebuild and path.exists():
        with closing(sqlite3.connect(path)) as db:
            meta = db.execute('SELECT version FROM cache_version').fetchone()
            if meta == (version,):
                positions = sync_documents(db, corpus, wanted)
                return CorpusIndex(path, corpus, version), positions
    # Publish only a complete first build. Crashes leave the previous file intact.
    with tempfile.TemporaryDirectory(dir=path.parent) as folder:
        new = Path(folder) / 'new.sqlite'
        with closing(CorpusIndex(new, [], version)) as index, index.db as db:
            db.execute('CREATE TABLE cache_version(version TEXT)')
            db.execute('INSERT INTO cache_version VALUES(?)', (version,))
            db.execute('CREATE TABLE manifest(id INTEGER PRIMARY KEY,digest BLOB UNIQUE)')
            positions = sync_documents(db, corpus, wanted)
        os.replace(new, path)
    return CorpusIndex(path, corpus, version), positions


def open_index(stack, corpus):
    if '--cache' in sys.argv:
        folder = Path(sys.argv[sys.argv.index('--cache') + 1])
        try:
            folder.mkdir(mode=0o700, parents=True, exist_ok=True)
            info = folder.lstat()
            if folder.is_symlink() or info.st_uid != os.getuid() or info.st_mode & 0o077:
                raise PermissionError()
            # SAG2 uses additional readers during expansion. Lock across all hops.
            fd = os.open(folder, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
            stack.callback(os.close, fd)
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
            path = folder / 'index.sqlite'
            for suffix in ('', '-journal', '-wal', '-shm'):
                file = Path(str(path) + suffix)
                if file.is_symlink() or (file.exists() and (
                        not file.is_file() or file.stat().st_nlink != 1 or
                        file.stat().st_uid != os.getuid() or file.stat().st_mode & 0o077)):
                    raise PermissionError()
            try:
                return persistent(path, corpus)
            except sqlite3.DatabaseError as exc:
                if getattr(exc, 'sqlite_errorcode', None) not in (sqlite3.SQLITE_NOTADB, sqlite3.SQLITE_CORRUPT):
                    raise
                return persistent(path, corpus, rebuild=True)
        except (OSError, sqlite3.DatabaseError):
            pass  # Busy or unwritable cache: isolate this search, never serve stale data.
    folder = stack.enter_context(tempfile.TemporaryDirectory())
    return CorpusIndex(Path(folder) / 'index.sqlite', corpus, 'one-shot'), range(-1, len(corpus))


async def main(data):
    corpus = data['documents']
    os.umask(0o077)
    async with AsyncExitStack() as stack:
        scorer = LocalEvidence()
        if '--jev' in sys.argv:
            class NoRedirect:
                def post(self, *args, **kwargs):
                    return session.post(*args, allow_redirects=False, **kwargs)
            session = await stack.enter_async_context(aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=10)))
            scorer = jev(NoRedirect())
        index, positions = open_index(stack, corpus)
        try:
            result = await search_sag2(index, scorer, data['query'], max_hops=2,
                                       candidate_k=max(20, data['top'] * 3), seed_k=5)
            rows = []
            for hit in result['candidates']:
                i = positions[hit['document_id']]
                spans = json.loads(hit['spans'])
                pos = spans[0][0]
                if hit.get('matched_line'):
                    for start, end in spans:
                        match = corpus[i]['text'].find(hit['matched_line'], start, end)
                        if match >= 0:
                            pos = match
                            break
                rows.append(dict(index=i, score=hit['jev_score'], hop=hit['hop'],
                                 line=1 + corpus[i]['text'].count('\n', 0, max(0,pos))))
            return rows
        finally:
            index.close()


if __name__ == '__main__':
    if '--lines' in sys.argv:
        from sag2 import _cached_tokenize
        for line in sys.stdin:
            rows = asyncio.run(main(json.loads(line)))
            _cached_tokenize.cache_clear()
            del line
            print(json.dumps(rows), flush=True)
    else:
        print(json.dumps(asyncio.run(main(json.load(sys.stdin)))))
