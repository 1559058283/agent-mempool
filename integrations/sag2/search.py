"""Official SAG2 traversal, with a deterministic offline scorer instead of Jev."""
import asyncio
import aiohttp
import hashlib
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


async def main(data):
    corpus = data['documents']
    os.umask(0o077)
    async with AsyncExitStack() as stack:
        folder = stack.enter_context(tempfile.TemporaryDirectory())
        scorer = LocalEvidence()
        if '--jev' in sys.argv:
            class NoRedirect:
                def post(self, *args, **kwargs):
                    return session.post(*args, allow_redirects=False, **kwargs)
            session = await stack.enter_async_context(aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=10)))
            scorer = jev(NoRedirect())
        index = CorpusIndex(Path(folder) / 'index.sqlite', corpus, 'one-shot')
        try:
            result = await search_sag2(index, scorer, data['query'], max_hops=2,
                                       candidate_k=max(20, data['top'] * 3), seed_k=5)
            rows = []
            for hit in result['candidates']:
                i = hit['document_id'] - 1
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
