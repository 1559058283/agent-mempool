param([switch]$Check)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName PresentationFramework
[xml]$layout=Get-Content (Join-Path $PSScriptRoot 'Capsule.xaml') -Raw -Encoding UTF8
$w=[Windows.Markup.XamlReader]::Load([Xml.XmlNodeReader]::new($layout))
foreach($n in 'Panel Bar Body Nav Status Summary Receipt Reload Fold Pin ExitButton Scroller'.Split(' ')){
 Set-Variable -Name $n -Value $w.FindName($n)
}
$version=(Get-Content (Join-Path $PSScriptRoot 'version.txt') -Raw).Trim()
$settings=Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Mempool\display.json'
$options=@{Codex=$true;Claude=$true;Antigravity=$true;Total=$true;Dark=$false}
if(!$Check -and (Test-Path -LiteralPath $settings)){
 try{(Get-Content -LiteralPath $settings -Encoding UTF8 -Raw|ConvertFrom-Json).PSObject.Properties|ForEach-Object{$options[$_.Name]=$_.Value}}catch{$Status.Text='显示偏好读取失败'}
}
function Save-Options {
 if($Check){return}
 try{
  [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($settings))
  $options|ConvertTo-Json|Set-Content -LiteralPath $settings -Encoding UTF8
 }catch{$Status.Text='显示偏好保存失败'}
}
function Set-Theme {
 $palette=if($options.Dark){'#15181C','#23282D','#F4F6F8','#AAB4BF','#70E3CA','#173D38','#364247'}else{'#F2F4F6','#FFFFFF','#192128','#57636D','#006D61','#D5ECE7','#E1E8E9'}
 $i=0
 foreach($key in 'Base Card Ink Muted Mint Wash Hover'.Split(' ')){$w.Resources[$key]=[Windows.Media.BrushConverter]::new().ConvertFromString($palette[$i++])}
}
Set-Theme
$area=[Windows.SystemParameters]::WorkArea
$w.Left=$area.Right-$w.Width-20
$w.Top=$area.Top+20
$Panel.Height=[Math]::Min(508.0,$area.Height-110)
function Set-Open($open){
 if(!$Check -and [Windows.SystemParameters]::ClientAreaAnimation){
  $Panel.BeginAnimation([Windows.UIElement]::OpacityProperty,$null)
  $Panel.BeginAnimation([Windows.FrameworkElement]::HeightProperty,$null)
  if(!$open -and $Panel.Visibility -eq 'Visible'){
   $fade=[Windows.Media.Animation.DoubleAnimation]::new(1,0,[TimeSpan]::FromMilliseconds(150))
   $shrink=[Windows.Media.Animation.DoubleAnimation]::new($Panel.Height,0,[TimeSpan]::FromMilliseconds(240))
   $shrink.EasingFunction=[Windows.Media.Animation.CubicEase]::new()
   $shrink.Add_Completed({$Panel.Visibility='Collapsed';Set-Open $false})
   $Panel.BeginAnimation([Windows.UIElement]::OpacityProperty,$fade)
   $Panel.BeginAnimation([Windows.FrameworkElement]::HeightProperty,$shrink)
   return
  }
 }
 $right=$w.Left+$w.Width
 $Panel.Visibility=if($open){'Visible'}else{'Collapsed'}
 $Fold.Content=if($open){'⌃'}else{'⌄'}
 $w.Width=if($open){460}else{292}
 $bounds=[Windows.SystemParameters]::WorkArea
 if($right -ge $bounds.Left -and $right -le $bounds.Right){
  $w.Left=[Math]::Max($bounds.Left,$right-$w.Width)
  if($open){$w.Top=[Math]::Max($bounds.Top,[Math]::Min($w.Top,$bounds.Bottom-$Panel.Height-102))}
 }else{$w.Left=$right-$w.Width}
}
if(!$Check){
$p=New-Object Diagnostics.Process
$p.StartInfo.FileName=(Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
$p.StartInfo.Arguments='--optimize-for-size bridge.mjs'
$p.StartInfo.WorkingDirectory=$PSScriptRoot
$p.StartInfo.UseShellExecute=$false
$p.StartInfo.CreateNoWindow=$true
$p.StartInfo.RedirectStandardInput=$true
$p.StartInfo.RedirectStandardOutput=$true
$p.StartInfo.StandardOutputEncoding=[Text.Encoding]::UTF8
[void]$p.Start()
$writer=[IO.StreamWriter]::new($p.StandardInput.BaseStream,[Text.UTF8Encoding]::new($false))
$writer.AutoFlush=$true
}
function send($op,$text='',$id='',$engine='basic'){
 if($Check){$script:lastAction=$op;return;}
 if(!$p.HasExited){$writer.WriteLine((@{op=$op;text=$text;id=$id;engine=$engine}|ConvertTo-Json -Compress))}
}
function quotaText($rows){
 $parts=foreach($win in $rows){if($null -ne $win -and (!$win.resets_at -or $win.resets_at -gt [DateTimeOffset]::UtcNow.ToUnixTimeSeconds())){ $label=if($win.minutes -eq 300){'5h'}elseif($win.minutes -eq 10080){'7d'}else{"$($win.minutes)m"}; "$label $([math]::Round($win.remaining))%" }}
 if(!$parts){return '暂无读数'}
 return $parts -join '   '
}
$hideReceipt=New-Object Windows.Threading.DispatcherTimer
$hideReceipt.Interval=[TimeSpan]::FromSeconds(6)
$hideReceipt.Add_Tick({$Receipt.Visibility='Collapsed';$hideReceipt.Stop()})
$Receipt.Add_Click({
 if($Receipt.Tag){
  $dir=Join-Path $HOME 'Downloads\Mempool'
  if($Receipt.Tag -is [string] -and $Receipt.Tag -match '^Received-[\p{L}\p{N}_ -]+$'){$dir=Join-Path $dir $Receipt.Tag}
  if(Test-Path -LiteralPath $dir -PathType Container){Invoke-Item -LiteralPath $dir}
 }
 $Receipt.Visibility='Collapsed';$hideReceipt.Stop()
})
function fileNotice($text,$received=$false){
 $Status.Text=$text
 $Receipt.Tag=$received
 $Receipt.Content=$text
 $Receipt.Visibility='Visible'
 $hideReceipt.Stop()
 $hideReceipt.Interval=[TimeSpan]::FromSeconds($(if($received){14}else{6}))
 if($received -and [Windows.SystemParameters]::ClientAreaAnimation){
  $fade=[Windows.Media.Animation.DoubleAnimation]::new(0,1,[Windows.Duration]::new([TimeSpan]::FromMilliseconds(240)))
  $Receipt.BeginAnimation([Windows.UIElement]::OpacityProperty,$fade)
 }
 $hideReceipt.Start()
}
function showHistory($report){
 [xml]$markup=@'
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" Title="知识库使用情况" Width="590" Height="580" WindowStartupLocation="CenterScreen" Background="#15181C" Foreground="White">
 <Grid Margin="16"><Grid.RowDefinitions><RowDefinition Height="Auto"/><RowDefinition Height="2*"/><RowDefinition Height="3*"/><RowDefinition Height="Auto"/></Grid.RowDefinitions>
 <TextBlock Name="Stats" TextWrapping="Wrap" Margin="0,0,0,12"/>
 <ListBox Name="Logs" Grid.Row="1" HorizontalContentAlignment="Stretch"/>
 <TextBox Name="Details" Grid.Row="2" Margin="0,10" IsReadOnly="True" TextWrapping="Wrap" VerticalScrollBarVisibility="Auto" Padding="8"/>
 <StackPanel Grid.Row="3">
 <TextBlock TextWrapping="Wrap" Text="填写所有应命中的完整标题，包含漏掉的笔记，用 | 分隔。留空取消标注。Recall@3 按每题前 3 条找回的预期标题比例取平均。"/>
 <TextBox Name="Gold" Margin="0,8" MaxLength="8192" Padding="5"/>
 <Button Name="Save" Content="保存标注" Padding="6" IsEnabled="False"/>
 </StackPanel></Grid>
</Window>
'@
 $dialog=[Windows.Markup.XamlReader]::Load(([System.Xml.XmlNodeReader]::new($markup)))
 foreach($key in 'Stats Logs Details Gold Save'.Split(' ')){Set-Variable -Name $key -Value $dialog.FindName($key)}
 $Stats.Text=$report.caption+'  ·  '+$report.metric
 foreach($r in $report.rows){
  $date=[DateTimeOffset]::FromUnixTimeMilliseconds([long]$r.at).LocalDateTime.ToString('MM-dd HH:mm:ss')
  [void]$Logs.Items.Add("$date  $($r.agent)  $($r.query)")
 }
 $Logs.Add_SelectionChanged({
  if($Logs.SelectedIndex -lt 0){return}
  $r=$report.rows[$Logs.SelectedIndex]
  $Save.IsEnabled=!$r.failed
  $Gold.Text=$r.gold -join ' | '
  $info=if($r.failed){'失败'}else{"$($r.hits.Count) 条"}
  $parts=@("$($r.agent) · $($r.session) · $($r.scope) · $info · $($r.ms) ms",$r.query)
  foreach($hit in $r.hits){$parts+=($hit.title+"`n"+$hit.summary)}
  $Details.Text=$parts -join "`n`n"
 })
 $Save.Add_Click({send 'history' $Gold.Text $report.rows[$Logs.SelectedIndex].id; $dialog.Close()})
 if($Logs.Items.Count){$Logs.SelectedIndex=0}else{$Details.Text='暂无记录。连接新版 MCP 后，调用 memory_search 即可记录。'}
 $script:choosing=$true
 try{[void]$dialog.ShowDialog()}finally{$script:choosing=$false}
}
function Add-Label($parent,$value,$tone='Ink',$size=13){
 $t=[Windows.Controls.TextBlock]::new()
 $t.Text=$value;$t.FontSize=$size;$t.Margin='6,5';$t.TextWrapping='Wrap'
 if($size -ge 15){$t.FontWeight='SemiBold'}
 $t.SetResourceReference([Windows.Controls.TextBlock]::ForegroundProperty,$tone)
 [void]$parent.Children.Add($t)
}
function Add-Row($parent,$columns=2){
 $row=[Windows.Controls.Primitives.UniformGrid]::new()
 $row.Columns=$columns;$row.Margin='0,3';[void]$parent.Children.Add($row)
 return $row
}
function Add-Card($parent){
 $b=[Windows.Controls.Border]::new()
 $b.SetResourceReference([Windows.Controls.Border]::BackgroundProperty,'Card')
 $b.CornerRadius=14;$b.Padding=8;$b.Margin='0,4';$b.Child=[Windows.Controls.StackPanel]::new()
 [void]$parent.Children.Add($b)
 return $b.Child
}
function Add-Action($parent,$label,$click,$tag=$null,$selected=$false,$hint=''){
 $btn=[Windows.Controls.Button]::new()
 $btn.Tag=$tag;$btn.Margin=2
 if($hint){
  $desc=[Windows.Controls.StackPanel]::new()
  Add-Label $desc $label 'Ink' 13
  Add-Label $desc $hint 'Muted' 12
  $btn.Content=$desc;$btn.HorizontalContentAlignment='Left'
  $btn.SetResourceReference([Windows.Controls.Button]::BackgroundProperty,'Card')
 }else{$btn.Content=$label}
 if($selected){
  $btn.SetResourceReference([Windows.Controls.Button]::BackgroundProperty,'Wash')
  $btn.SetResourceReference([Windows.Controls.Button]::ForegroundProperty,'Mint')
  $btn.FontWeight='SemiBold'
 }
 [Windows.Automation.AutomationProperties]::SetName($btn,("$label $hint").Trim())
 $btn.Add_Click($click);[void]$parent.Children.Add($btn)
}
function Add-Field($parent,$label,$max=160){
 Add-Label $parent $label 'Muted' 12
 $field=[Windows.Controls.TextBox]::new()
 $field.MaxLength=$max
 [Windows.Automation.AutomationProperties]::SetName($field,$label)
 [void]$parent.Children.Add($field)
 return $field
}
$cache=@{}
$page='用量'
$sub=''
$staged=''
$holding=$false
$askBusy=$false
$sending=$false
function Show-Meter {
 $v=$cache.meter
 $lines=@{}
 $lines.Codex=quotaText $v.codex
 $lines.Claude=quotaText $v.claude
 $q=$cache.quota
 $lines.Antigravity=if($q.state -eq 'ready'){(@(foreach($b in $q.snapshot.buckets){"$($b.name)   $(quotaText $b.windows)"}) -join [Environment]::NewLine)}else{'暂无读数 · 请检查 agy 登录'}
 $Summary.Text='Mempool'
 foreach($name in 'Codex','Claude','Antigravity'){
  if($options[$name] -and $lines[$name] -match '\d+%'){$Summary.Text="$name   $($lines[$name].Split([char]10)[0])";break}
 }
 if($page -ne '用量' -or $sub){return}
 $Body.Children.Clear()
 $row=Add-Row $Body
 Add-Label $row '额度与余额' 'Ink' 15
 Add-Action $row '管理显示' {Show-Page '用量' '管理显示'}
 $box=Add-Card $Body
 foreach($name in 'Codex','Claude','Antigravity'){
  if(!$options[$name]){continue}
  $row=Add-Row $box
  Add-Label $row $(if($name -eq 'Claude'){'Claude Code'}else{$name}) 'Ink' 14
  Add-Label $row $lines[$name] 'Mint' 12
  if($lines[$name] -match '(\d+)%'){
   $track=[Windows.Controls.Border]::new()
   $track.Margin='6,0,6,8';$track.Height=5;$track.CornerRadius=3
   $track.SetResourceReference([Windows.Controls.Border]::BackgroundProperty,'Hover')
   $fill=[Windows.Controls.Border]::new()
   $fill.HorizontalAlignment='Left';$fill.CornerRadius=3
   $fill.SetResourceReference([Windows.Controls.Border]::BackgroundProperty,'Mint')
   $track.Tag=[Math]::Min(100,[int]$Matches[1]);$track.Child=$fill
   $track.Add_SizeChanged({$this.Child.Width=$this.ActualWidth*$this.Tag/100})
   $track.ToolTip='首个额度窗口剩余 '+$track.Tag+'%'
   [void]$box.Children.Add($track)
  }
 }
 if($options.Total){
  $box=Add-Card $Body
  Add-Label $box '今日 Token' 'Muted' 12
  Add-Label $box ('{0:N0}' -f ([long]$v.tokens+[long]$v.claudeTokens)) 'Ink' 22
  Add-Label $box ("Codex  {0:N0}      Claude Code  {1:N0}" -f [long]$v.tokens,[long]$v.claudeTokens) 'Muted' 12
 }
 foreach($item in $v.tasks){Add-Label $Body "$($item.client)  ·  $($item.title)  $($item.percent)%"}
 Add-Action $Body '知识库使用情况   ›' {send 'history'}
}
function Show-Settings {
 Add-Action $Body '‹  管理显示' {Show-Page '用量'}
 $box=Add-Card $Body
 foreach($k in 'Codex','Claude','Antigravity','Total','Dark'){
  $c=[Windows.Controls.CheckBox]::new()
  $c.Content=switch($k){Total{'今日用量'} Dark{'深色外观'} Claude{'Claude Code'} default{$k}}
  $c.Tag=$k;$c.IsChecked=$options[$k]
  $c.Add_Click({$options[$this.Tag]=$this.IsChecked;Set-Theme;Save-Options;Show-Meter})
  [void]$box.Children.Add($c)
 }
 Add-Label $Body "Windows 预览版  $version" 'Muted' 12
 Add-Action $Body '检查更新' {$Status.Text='正在检查…';send 'update'} $null $true
 Add-Action $Body '打开 Windows 发布页' {Start-Process 'https://github.com/1559058283/agent-mempool/releases?q=windows'}
}
function Show-Library {
 $isLink=$page -eq '链接'
 $choices=if($isLink){'分类','专题','从会话收录'}else{'我的笔记','写笔记','会话归档'}
 if(!$sub){$script:sub=$choices[0]}
 $row=Add-Row $Body 3
 foreach($x in $choices){Add-Action $row $x {Show-Page $page $this.Tag} $x ($sub -eq $x)}
 if($sub -eq '写笔记'){
  $script:note=Add-Field $Body '仅保存到个人知识库 · 最多 1000 字' 1000
  $note.AcceptsReturn=$true;$note.TextWrapping='Wrap';$note.Height=150;$note.VerticalScrollBarVisibility='Auto'
  $note.Text=$script:draft
  $note.Add_TextChanged({$script:draft=$this.Text})
  Add-Action $Body '保存笔记' {if($note.Text.Trim()){send 'save' $note.Text}} $null $true
  return
 }
 $script:sourceKey=switch($sub){'从会话收录'{'suggest'} '会话归档'{'scan'} '我的笔记'{'notes'} default{'links'}}
 $script:searchBox=Add-Field $Body $(if($isLink){'搜索名称或网址'}else{'搜索标题或来源'})
 $script:results=[Windows.Controls.StackPanel]::new()
 [void]$Body.Children.Add($results)
 $searchBox.Add_TextChanged({$script:section='';$script:limit=24;Show-Results})
 $script:limit=24
 Show-Results
 if(!$Check){send $sourceKey}
}
function Show-Results {
 $results.Children.Clear()
 if(!$cache.ContainsKey($sourceKey)){Add-Label $results '正在读取本机内容…' 'Muted';return}
 $term=$searchBox.Text.Trim().ToLowerInvariant()
 $rows=@($cache[$sourceKey]|Where-Object{$_ -and "$($_.title) $($_.site) $($_.repo) $($_.client) $($_.group)".ToLowerInvariant().Contains($term)})
 if($sourceKey -eq 'links'){
  $groups=@($rows|Group-Object -Property {if($sub -eq '专题'){if($options['topic'+$_.key]){$options['topic'+$_.key]}else{'未分组'}}else{$_.group}})
  if(!$term -and !$section -and $groups.Count){
   $grid=Add-Row $results 2
   foreach($g in $groups){
    Add-Action $grid $g.Name {$script:section=$this.Tag;Show-Results} $g.Name $false "$($g.Count) 个入口"
   }
   return
  }
  if($section){
   Add-Action $results "‹  $section" {$script:section='';Show-Results}
   $rows=@($groups|Where-Object Name -eq $section|ForEach-Object{$_.Group})
  }
  $rows=@($rows|Sort-Object -Property { [bool]$options['pin'+$_.key] },{ [int]$options['use'+$_.key] } -Descending)
 }
 if(!$rows.Count){
  $msg=switch($sourceKey){links{'还没有匹配的链接。可从已归档会话收录。'} suggest{'已归档的会话里没有新的可收录链接。'} notes{'没有匹配的笔记。可先写一条个人笔记。'} scan{'没有匹配的本机会话。'}}
  Add-Label $results $msg 'Muted'
 }
 foreach($r in ($rows|Select-Object -First $limit)){
  switch($sourceKey){
   links {
    $dock=[Windows.Controls.DockPanel]::new()
    [void]$results.Children.Add($dock)
    Add-Action $dock '···' {Show-LinkDetail $this.Tag} $r
    [Windows.Controls.DockPanel]::SetDock($dock.Children[0],'Right')
    $dock.Children[0].ToolTip='置顶、复制与专题'
    $title=if($options['pin'+$r.key]){"★  $($r.title)"}else{$r.title}
    Add-Action $dock $title {
     $link=$this.Tag
     $uri=[uri]$link.url
     if($uri.IsAbsoluteUri -and $uri.Scheme -in 'http','https' -and !$uri.UserInfo){
      try{Start-Process -FilePath $uri.AbsoluteUri;$options['use'+$link.key]=1+[int]$options['use'+$link.key];Save-Options}
      catch{fileNotice '打开链接失败'}
     }
    } $r $false $r.site
   }
   suggest {Add-Action $results $r.title {send 'add' $this.Tag.url $this.Tag.title} $r $false "$($r.site)  ·  点击收录"}
   notes {Add-Action $results $r.title {$script:noteID=$this.Tag.id;send 'detail' '' $noteID} $r $false $r.repo}
   scan {Add-Action $results $r.title {
    if([Windows.MessageBox]::Show($w,'仅将选中的会话归档到本机，不调用模型。','确认归档','YesNo','Question','No') -eq 'Yes'){send 'archive' '' $this.Tag.id}
   } $r $false "$($r.client)  ·  $($r.day)  ·  归档到本机"}
  }
 }
 if($rows.Count -gt $limit){Add-Action $results '显示更多' {$script:limit+=24;Show-Results}}
}
function Show-LinkDetail($link){
 $results.Children.Clear()
 Add-Action $results '‹  返回链接' {Show-Results}
 Add-Label $results $link.title 'Ink' 15
 Add-Label $results $link.site 'Muted'
 $row=Add-Row $results
 Add-Action $row '复制网址' {try{[Windows.Clipboard]::SetText($this.Tag.url);fileNotice '已复制网址'}catch{fileNotice '复制失败，请重试'}} $link
 Add-Action $row $(if($options['pin'+$link.key]){'取消置顶'}else{'置顶'}) {
  $k='pin'+$this.Tag.key;$options[$k]=!$options[$k];Save-Options;Show-Results
 } $link
 $script:topic=Add-Field $results '专题名称 · 留空移出专题' 32
 $topic.Text=$options['topic'+$link.key]
 Add-Action $results '保存专题' {$options['topic'+$this.Tag.key]=$topic.Text.Trim();Save-Options;$script:section='';Show-Results} $link $true
}
function Show-People {
 if(!$sub){$script:sub='联系人'}
 $row=Add-Row $Body
 foreach($mode in '联系人','传文件'){Add-Action $row $mode {Show-Page '同事' $this.Tag} $mode ($sub -eq $mode)}
 if($sub -eq '传文件'){
  $box=Add-Card $Body
  if($staged){
   Add-Label $box ([IO.Path]::GetFileName($staged)) 'Ink' 15
   Add-Label $box '选择下方同事，确认后发送' 'Muted'
   if(!$sending){Add-Action $box '移除' {$script:staged='';Show-Page '同事' '传文件'}}
  }else{
   Add-Label $box '拖入文件或 Skill 文件夹' 'Ink' 15
   Add-Label $box '每次一项，最多 16 MiB。收到的文件不会自动运行。' 'Muted'
   Add-Action $box '选择文件' {
    $script:choosing=$true
    try{$dlg=New-Object Microsoft.Win32.OpenFileDialog;if($dlg.ShowDialog($w)){Set-Staged $dlg.FileName}}finally{$script:choosing=$false}
   } $null $true
  }
  Add-Action $Body '按同事查看文件' {
   $dir=Join-Path $HOME 'Downloads\Mempool'
   if(Test-Path -LiteralPath $dir){Invoke-Item -LiteralPath $dir}else{fileNotice '还没有收到文件'}
  }
 }else{
  Add-Action $Body '查询记录 · 双向' {$script:sub='记录';Show-Receipts;send 'list'}
  Add-Action $Body '＋  用连接码添加同事' {
   $Body.Children.Clear()
   Add-Action $Body '‹  返回同事' {Show-Page '同事'}
   Add-Label $Body '粘贴对方发来的连接码'
   $script:codeBox=[Windows.Controls.PasswordBox]::new();$codeBox.Padding=8;$codeBox.MaxLength=128
   [void]$Body.Children.Add($codeBox)
   Add-Action $Body '连接' {send 'connect' $codeBox.Password.Trim();$codeBox.Clear();$Status.Text='等待双方核对…'} $null $true
   [void]$codeBox.Focus()
  } $null $true
 }
 $script:people=[Windows.Controls.StackPanel]::new()
 [void]$Body.Children.Add($people)
 Show-Roster
}
function Show-Roster {
 $people.Children.Clear()
 $files=$sub -eq '传文件'
 $rows=@($cache.list|Where-Object{$_})
 if(!$rows.Count){Add-Label $people '暂未连接同事' 'Muted';return}
 Add-Label $people $(if($files){'接收人'}else{'已连接的同事'}) 'Muted' 12
 foreach($r in $rows){
  $suffix=$r.id.Substring([Math]::Max(0,$r.id.Length-6))
  $hint=if($files){if(!$r.canSend){'等待连接'}elseif($sending){'发送中…'}elseif(!$staged){'可接收'}else{'发送给这位同事'}}elseif($r.canAsk){'查授权笔记  ›'}else{'未开放查询'}
  Add-Action $people $r.label {
   if($sub -eq '传文件'){Send-Staged $this.Tag}else{Show-Query $this.Tag}
  } $r $false "$suffix   ·   $hint"
  $person=$people.Children[$people.Children.Count-1]
  $avatar=[Windows.Controls.Border]::new()
  $avatar.Width=36;$avatar.Height=36;$avatar.CornerRadius=18;$avatar.Margin='4,0,8,0'
  $avatar.SetResourceReference([Windows.Controls.Border]::BackgroundProperty,'Wash')
  $initial=[Windows.Controls.TextBlock]::new()
  $initial.Text=[Globalization.StringInfo]::GetNextTextElement([string]$r.label)
  $initial.FontSize=16;$initial.HorizontalAlignment='Center';$initial.VerticalAlignment='Center'
  $initial.SetResourceReference([Windows.Controls.TextBlock]::ForegroundProperty,'Mint')
  $avatar.Child=$initial
  $tile=[Windows.Controls.DockPanel]::new()
  $desc=$person.Content;$person.Content=$null
  [void]$tile.Children.Add($avatar);[void]$tile.Children.Add($desc)
  $person.Content=$tile
  $person.IsEnabled=if($files){$r.canSend -and $staged -and !$sending}else{[bool]$r.canAsk}
 }
}
function Set-Staged($path){
 if($sending){return}
 $script:staged=$path
 Set-Open $true
 Show-Page '同事' '传文件'
 send 'list'
}
function Send-Staged($peer){
 if($sending -or !$staged -or !$peer.canSend){return}
 $script:choosing=$true
 try{
  if([Windows.MessageBox]::Show($w,"原样发送 $staged 给 $($peer.label) · $($peer.id)？请检查敏感信息。",'确认发送','YesNo','Question','No') -eq 'Yes'){
   $script:sending=$true;send 'send' $staged $peer.id;Show-Page '同事' '传文件'
  }
 }finally{$script:choosing=$false}
}
function Show-Query($peer){
 $script:sub='查询';$script:peerID=$peer.id
 $Body.Children.Clear()
 Add-Action $Body '‹  返回联系人' {Show-Page '同事'}
 Add-Label $Body $peer.label 'Ink' 15
 $script:question=Add-Field $Body '查询对方授权的笔记 · 请勿输入敏感信息' 320
 $script:engine=[Windows.Controls.ComboBox]::new()
 $engine.ItemsSource=@('basic');$engine.SelectedIndex=0;$engine.Padding=6
 [void]$Body.Children.Add($engine)
 Add-Action $Body '查授权笔记' {
  if($askBusy){fileNotice '请等待上一次查询完成';return}
  if(!$question.Text.Trim()){return}
  if($engine.SelectedItem -match 'sag2-jev' -and [Windows.MessageBox]::Show($w,'问题和授权片段可能发送至云端评分，继续吗？','Zev','YesNo','Question','No') -ne 'Yes'){return}
  $script:askBusy=$true;$answer.Text='正在检索…'
  send 'ask' $question.Text.Trim() $peerID $engine.SelectedItem
 } $null $true
 $script:answer=[Windows.Controls.TextBox]::new()
 $answer.IsReadOnly=$true;$answer.TextWrapping='Wrap'
 [void]$Body.Children.Add($answer)
 send 'engines' '' $peerID
}
$taskFilter='当前'
$taskBusy=$false
function Invoke-LocalTask($action='list',$item=$null,$title=''){
 if($script:taskBusy){return}
 if($action -eq 'trash'){
  $script:choosing=$true
  try{
   if([Windows.MessageBox]::Show($w,"将「$($item.title)」移到回收站？可恢复，保留原会话和文件。",'移到回收站','OKCancel','Question') -ne 'OK'){return}
  }finally{$script:choosing=$false}
 }
 if($action -eq 'restore'){$script:taskFilter=if($item.state -eq 'done'){'已完成'}else{'当前'}}
 if($action -in 'todo','add'){$script:taskFilter='当前'}
 $script:taskBusy=$true
 send 'tasks' (@{action=$action;id=$item.id;revision=$item.revision;title=$title}|ConvertTo-Json -Compress)
}
function Edit-LocalTask($item=$null){
 $Body.Children.Clear()
 $script:taskField=Add-Field $Body '个人任务 · 只保存在本机，不会自动执行' 120
 $taskField.Text=[string]$item.title
 $row=Add-Row $Body
 Add-Action $row '取消' {Show-Inbox}
 Add-Action $row '保存' {
  if(!$taskField.Text.Trim()){fileNotice '请输入任务名称';return}
  $act=if($this.Tag){'rename'}else{'add'}
  Invoke-LocalTask $act $this.Tag $taskField.Text
 } $item $true
 [void]$taskField.Focus()
}
function Show-Inbox {
 $Body.Children.Clear()
 $row=Add-Row $Body
 Add-Action $row '新建任务' {Edit-LocalTask} $null $true
 Add-Action $row '会话与协作' {$script:sub='时间线';Show-Desk;send 'desk' 'scan'}
 if(!$cache.tasks){Add-Label $Body '正在读取本机任务…';return}
 $row=Add-Row $Body 3
 $groups=@{'当前'=@();'已完成'=@();'回收站'=@()}
 foreach($t in $cache.tasks.items){
  $key=if($t.trashed){'回收站'}elseif($t.state -eq 'done'){'已完成'}else{'当前'}
  $groups[$key]+=$t
 }
 foreach($key in '当前','已完成','回收站'){
  Add-Action $row "$key  $($groups[$key].Count)" {$script:taskFilter=$this.Tag;Show-Inbox} $key ($key -eq $taskFilter)
 }
 if($cache.tasks.skipped){Add-Label $Body '部分流程未能读取，请刷新核对。' 'Muted'}
 if(!$groups[$taskFilter].Count){Add-Label $Body $(if($taskFilter -eq '当前'){'新建第一条待办，无需项目或账号。'}else{'这里还没有任务。'}) 'Muted'}
 $last=''
 foreach($t in $groups[$taskFilter]){
  if($taskFilter -eq '当前' -and $last -ne $t.state){
   $last=$t.state
   Add-Label $Body (@{'attention'='需要你处理';'active'='进行中';'todo'='待办'}[$last]) 'Ink' 13
  }
  $card=Add-Card $Body
  if($t.trashed){
   Add-Label $card $t.title
   Add-Action $card '恢复' {Invoke-LocalTask 'restore' $this.Tag} $t $true
   continue
  }
  if($t.source -eq 'local'){
   Add-Label $card $t.title
   $actionRow=Add-Row $card 4
   if($t.state -eq 'todo'){Add-Action $actionRow '进行中' {Invoke-LocalTask 'active' $this.Tag} $t}
   if($t.state -ne 'todo'){Add-Action $actionRow '移回待办' {Invoke-LocalTask 'todo' $this.Tag} $t}
   if($t.state -ne 'done'){Add-Action $actionRow '完成' {Invoke-LocalTask 'done' $this.Tag} $t $true}
   Add-Action $actionRow '改名' {Edit-LocalTask $this.Tag} $t
   Add-Action $actionRow '移除' {Invoke-LocalTask 'trash' $this.Tag} $t
  }else{
   Add-Action $card $t.title {send 'tasktrace' '' $this.Tag} $t.id $false "$($t.label) · $($t.detail)"
   if($t.state -eq 'done'){Add-Action $card '移到回收站' {Invoke-LocalTask 'trash' $this.Tag} $t}
  }
 }
}
function Show-Desk {
 if($sub -eq '任务'){Show-Inbox;return}
 $Body.Children.Clear()
 Add-Action $Body '‹  任务看板' {$script:sub='任务';Show-Inbox;Invoke-LocalTask}
 $d=$cache.desk
 if(!$d){Add-Label $Body '正在读取工作台…';return}
 $row=Add-Row $Body
 Add-Label $row '本机会话与协作' 'Ink' 15
 $toggle=[Windows.Controls.CheckBox]::new()
 $toggle.Content='启用';$toggle.IsChecked=$d.enabled
 $toggle.Add_Click({$this.IsEnabled=$false;send 'desk' $(if($this.IsChecked){'on'}else{'off'})})
 [void]$row.Children.Add($toggle)
 if(!$d.enabled){
  Add-Label $Body '开启后可查看会话、协作任务和交接。个人待办无需开启。' 'Muted'
  Add-Label $Body '使用自己的 AI 账号。团队工单、发布、日志与查库工具由团队单独配置。' 'Muted'
  return
 }
 $row=Add-Row $Body 3
 foreach($key in '时间线','会话交接','本机 AI'){Add-Action $row $key {$script:sub=$this.Tag;Show-Desk} $key ($key -eq $sub)}
 switch($sub){
  '本机 AI' {
   Add-Action $Body '重新扫描' {send 'desk' 'scan'} $null $true
   foreach($a in $d.agents){
    $box=Add-Card $Body
    Add-Label $box $a.name 'Ink' 15
    Add-Label $box $(if($a.connected){'已配置 MCP'}else{'已识别'}) 'Mint'
   }
   if(!$d.agents.Count){Add-Label $Body '未识别到已支持的 AI。'}
  }
  '会话交接' {
   Add-Label $Body '重启已配置 MCP 的会话，分别用 agent_sessions 登记，再指定对方发送。接收方用 agent_inbox 查看。' 'Muted'
   foreach($m in $d.messages){
    $box=Add-Card $Body
    Add-Label $box "$($m.from) → $($m.to)  ·  $($m.state)" 'Mint'
    Add-Label $box $m.text
   }
  }
  default {
   Add-Label $Body '最近 7 天 · 点击会话查看执行记录' 'Muted' 12
   if(!$d.sessions.Count){Add-Label $Body '没有可读取的 Codex、Claude Code 或 Antigravity 近期记录。'}
   foreach($s in $d.sessions){
    $summary=$s.summary
    if($summary.Length -gt 72){$summary=$summary.Substring(0,72)+'…'}
    $note=if($s.errors){" · $($s.errors) 次失败"}else{''}
    if($s.handoffs){$note+=" · $($s.handoffs) 次交接"}
    Add-Action $Body "$($s.client)  ·  $($s.session)$note" {Show-Trace $this.Tag $false} $s $false $summary
   }
  }
 }
}
function Show-Trace($session,$verbose,$limit=20){
 $Body.Children.Clear();$Scroller.ScrollToTop()
 Add-Action $Body $(if($sub -eq '任务'){'‹  任务看板'}else{'‹  会话列表'}) {Show-Desk}
 Add-Label $Body $session.session 'Ink' 15
 Add-Action $Body $(if($verbose){'收起执行明细'}else{'展开命令与文件明细'}) {
  Show-Trace $this.Tag.record (!$this.Tag.details)
 } @{record=$session;details=$verbose} $true
 $rows=@($session.items|Where-Object{$verbose -or $_.kind -eq 'chat' -or $_.handoff -or $_.status -in 'error','running'})
 foreach($item in ($rows|Select-Object -First $limit)){
  $box=Add-Card $Body
  if($item.parallel){
   $group=$item.parallel
   Add-Label $box ("{0} 路并行 · 重叠 {1:N2} 秒" -f $group.peak,($group.overlap/1000)) 'Mint'
   foreach($span in ($group.spans|Select-Object -First 6)){
    Add-Label $box ("↳ {0} · {1:N2} 秒" -f $span.agent,(($span.end-$span.start)/1000)) 'Muted'
   }
   if($group.spans.Count -gt 6){Add-Label $box '其余调用见时间线' 'Muted'}
  }
  $stamp=[DateTimeOffset]::FromUnixTimeMilliseconds([long]$item.time).LocalDateTime.ToString('HH:mm')
  $state=switch($item.status){error{' · 失败'} running{' · 进行中'} ok{' · 成功'} default{''}}
  Add-Label $box "$stamp   $($item.title)$state" 'Mint'
  Add-Label $box $item.detail
  foreach($child in $item.branch){Add-Label $box "↳ $($child.client) · $($child.title)   $($child.detail)" 'Muted'}
 }
 if(!$rows.Count){Add-Label $Body '本段只有执行明细，可在上方展开。'}
 if($rows.Count -gt $limit){Add-Action $Body '查看更多' {Show-Trace $this.Tag.record $this.Tag.details $this.Tag.limit} @{record=$session;details=$verbose;limit=($limit+20)}}
}
function Show-Receipts {
 $Body.Children.Clear();Add-Action $Body '‹  返回同事' {Show-Page '同事'}
 foreach($peer in $cache.list){
  Add-Label $Body $peer.label 'Ink' 15
  foreach($direction in 'outgoing','history'){
   $label=if($direction -eq 'outgoing'){'我查对方'}else{'对方查我'}
   Add-Label $Body "$label · $($peer.$direction.Count) 条" 'Mint'
   foreach($item in $peer.$direction){
    $stamp=[DateTimeOffset]::FromUnixTimeMilliseconds([long]$item.at).LocalDateTime.ToString('MM-dd HH:mm')
    Add-Label $Body "$stamp  $($item.query)   $($item.outcome)   $($item.engine)"
   }
  }
 }
}

function Show-Page($name,$mode=''){
 $script:page=$name;$script:sub=$mode;$script:section='';$script:noteID='';$script:peerID=''
 $Nav.Children.Clear();$Body.Children.Clear();$Scroller.ScrollToTop()
 foreach($tab in '用量','链接','记忆','同事','工作台'){Add-Action $Nav $tab {Show-Page $this.Tag} $tab ($page -eq $tab)}
 switch($name){
  用量 {if($mode){Show-Settings}else{Show-Meter}}
  同事 {Show-People}
  工作台 {$script:sub='任务';Show-Inbox;Invoke-LocalTask}
  default {Show-Library}
 }
}
function render($msg){
 $v=$msg.data
 switch($msg.kind){
  tasks {$script:taskBusy=$false;$cache.tasks=$v;if($page -eq '工作台' -and $sub -eq '任务'){Show-Inbox}}
  tasktrace {if($page -eq '工作台' -and $sub -eq '任务'){Show-Trace $v $false}}
  desk {$cache.desk=$v;if($page -eq '工作台' -and $sub -ne '任务'){Show-Desk}}
  history {showHistory $v}
  {$_ -in 'quota','meter'} {$cache[$msg.kind]=$v;Show-Meter}
  {$_ -in 'links','notes','scan','suggest'} {
   $cache[$msg.kind]=$v
   if($page -in '链接','记忆' -and $sub -ne '写笔记' -and $sourceKey -eq $msg.kind -and !$noteID){Show-Results}
  }
  detail {
   if($v.id -eq $noteID){
    $results.Children.Clear()
    Add-Action $results '‹  返回笔记' {$script:noteID='';Show-Results}
    Add-Label $results $v.body
   }
  }
  save {$script:draft='';fileNotice '已保存到个人知识库';if($sub -eq '写笔记'){Show-Page '记忆'}}
  archive {fileNotice '已归档到本机'}
  add {fileNotice '已收录链接';if($page -eq '链接'){Show-Page '链接'}}
  list {$cache.list=$v;if($sub -eq '记录'){Show-Receipts}elseif($page -eq '同事' -and $sub -ne '查询'){Show-Roster}}
  verify {$Status.Text="请双方核对 $v"}
  connect {fileNotice '连接成功';Show-Page '同事'}
  engines {if($peerID -eq $v.id){$engine.ItemsSource=@('basic')+@($v.names|Where-Object {$_ -and $_ -ne 'basic'});$engine.SelectedIndex=0}}
  received {
   if($v -is [bool]){fileNotice '已收到文件 · 打开下载目录' $true}
   else{fileNotice "$($v.sender) 发来文件`n$($v.file)" $v.folder}
  }
  send {
   $script:sending=$false
   if($v -eq 'SAVED'){$script:staged='';fileNotice '对方已保存文件'}
   elseif($v -eq 'BUSY'){fileNotice '对方忙，请稍后重试'}
   else{fileNotice '未确认送达，请先核对收件情况'}
   if($sub -eq '传文件'){Show-Page '同事' '传文件'}
  }
  ask {send 'list';$script:askBusy=$false;if($peerID -eq $v.id){$answer.Text=$v.answer}}
  update {$Status.Text=if([version]$v -gt [version]$version){"可更新至 $v · 打开发布页"}else{"已是最新版 $version"}}
  error {
   switch($v){
    tasks {$script:taskBusy=$false;fileNotice '未确认操作结果，请刷新任务后再试'}
    tasktrace {fileNotice '任务无法读取，请刷新看板'}
    desk {if($page -eq '工作台' -and $sub -ne '任务'){$Body.Children.Clear();Add-Action $Body '未能读取工作台 · 重试' {send 'desk' 'scan'}}}
    receive {fileNotice '文件接收未完成'}
    send {$script:sending=$false;fileNotice '未确认送达，请检查连接';if($sub -eq '传文件'){Show-Roster}}
    ask {send 'list';$script:askBusy=$false;fileNotice '查询失败，请检查授权与连接';if($peerID){$answer.Text='查询未完成'}}
    engines {fileNotice '无法读取引擎，可尝试关键词'}
    connect {fileNotice '连接失败，请检查连接码及网络'}
    update {$Status.Text='检查失败，可直接打开发布页'}
    save {fileNotice '未保存，请检查内容或重复笔记'}
    default {fileNotice '读取失败，请刷新重试'}
   }
  }
 }
 $Status.ToolTip=$Status.Text
}
$Bar.Add_MouseLeftButtonDown({if($_.ClickCount -eq 2){Set-Open $false}else{$w.DragMove()}})
$Fold.Add_Click({Set-Open ($Panel.Visibility -ne 'Visible')})
$Pin.Add_Click({$script:holding=!$holding;$Pin.Content=if($holding){'取消固定'}else{'固定展开'}})
$w.Add_MouseEnter({Set-Open $true})
$w.Add_MouseLeave({if(!$holding -and !$script:choosing -and !$Panel.IsKeyboardFocusWithin -and !$staged){Set-Open $false}})
$w.Add_KeyDown({if($_.Key -eq 'Escape'){Set-Open $false}})
$w.Add_PreviewDrop({param($sender,$e)
 if($e.Data.GetDataPresent([Windows.DataFormats]::FileDrop)){
  $e.Handled=$true
  $files=$e.Data.GetData([Windows.DataFormats]::FileDrop)
  if($files.Count -eq 1){Set-Staged $files[0]}else{fileNotice '每次拖入一项'}
 }
})
$ExitButton.Add_Click({$w.Close()})
$Reload.Add_Click({$script:next=[datetime]::MinValue;send 'list';if($page -eq '工作台'){if($sub -eq '任务'){Invoke-LocalTask}else{send 'desk' 'scan'}};if($page -in '链接','记忆' -and $sub -ne '写笔记'){send $sourceKey}})
Show-Page '用量'
if($Check){
 function Capture-Panel($name){
  $w.UpdateLayout()
  $root=$w.Content
  $bitmap=[Windows.Media.Imaging.RenderTargetBitmap]::new([int]$root.ActualWidth,[int]$root.ActualHeight,96,96,[Windows.Media.PixelFormats]::Pbgra32)
  $bitmap.Render($root)
  $encoder=[Windows.Media.Imaging.PngBitmapEncoder]::new()
  $encoder.Frames.Add([Windows.Media.Imaging.BitmapFrame]::Create($bitmap))
  $file=[IO.File]::Create((Join-Path $env:TEMP "mempool-$name.png"))
  try{$encoder.Save($file)}finally{$file.Dispose()}
 }
 function Invoke-Click($btn){$btn.RaiseEvent([Windows.RoutedEventArgs]::new([Windows.Controls.Button]::ClickEvent))}
 $w.Show();Set-Open $true
 render @{kind='meter';data=@{codex=@(@{minutes=300;remaining=82});claude=@(@{minutes=10080;remaining=71});tokens=12800;claudeTokens=3800}}
 render @{kind='quota';data=@{state='ready';snapshot=@{buckets=@(@{name='Gemini';windows=@(@{minutes=300;remaining=65})})}}}
 Capture-Panel 'usage'
 Invoke-Click $Body.Children[0].Children[1]
 if($sub -ne '管理显示'){throw 'Settings'}
 Capture-Panel 'settings'
 $cache.links=@(@{title='文档';group='需求与文档';site='example.org';key='one'},@{title='后台';group='业务后台';site='example.org';key='two'})
 Invoke-Click $Nav.Children[1]
 Capture-Panel 'links'
 Invoke-Click $results.Children[0].Children[0]
 if(!$section){throw 'Category drilldown'}
 $cache.notes=@(@{title='测试笔记';repo='个人';id='one'})
 Invoke-Click $Nav.Children[2]
 Invoke-Click $results.Children[0]
 if($lastAction -ne 'detail'){throw 'Note selection'}
 $cache.list=@(@{label='Lin';id='one';canAsk=$true;canSend=$true;outgoing=@(@{at=123456;query='查询共享笔记';outcome='已收到回复';engine='basic'})},@{label='Lin';id='two';canAsk=$false;canSend=$true})
 Invoke-Click $Nav.Children[3]
 Invoke-Click $Body.Children[1]
 if($sub -ne '记录' -or $Body.Children.Count -lt 5){throw 'Direction receipts'}
 Show-Page '同事'
 Invoke-Click $people.Children[1]
 render @{kind='ask';data=@{id='two';answer='wrong peer'}}
 if($answer.Text){throw 'Peer isolation'}
 Set-Staged 'sample.txt'
 if($lastAction -eq 'send' -or !$people.Children[2].IsEnabled){throw 'Stage before send'}
 $options.Dark=$true;Set-Theme
 Capture-Panel 'files'
 Invoke-Click $Nav.Children[4]
 render @{kind='tasks';data=@{items=@(@{id='local';source='local';title='校对文案';state='todo';revision='1'})}}
 if($Body.Children.Count -lt 4){throw 'Task inbox'}
 Capture-Panel 'tasks'
 Invoke-Click $Body.Children[0].Children[1]
 render @{kind='desk';data=@{enabled=$true;sessions=@(@{session='Review';client='Codex';summary='核对测试结果';handoffs=1;items=@(@{time=123456;kind='chat';title='进度更新';detail='检查完成'})})}}
 Capture-Panel 'desk'
 Invoke-Click $Body.Children[4]
 if($Body.Children.Count -lt 4){throw 'Timeline'}
 $fork=@{peak=2;overlap=350;spans=@(@{agent='claude';start=0;end=500},@{agent='codex';start=150;end=600})}
 Show-Trace @{session='Review';items=@(@{time=123456;kind='tool';handoff='codex';title='并行审查';detail='测试记录';parallel=$fork})} $false
 if($Body.Children[3].Child.Children.Count -lt 5){throw 'Parallel timeline'}
 Capture-Panel 'parallel'
 render @{kind='desk';data=@{enabled=$false}}
 if($Body.Children.Count -ne 4){throw 'Disabled desk'}
 Set-Open $false
 if($Panel.Visibility -ne 'Collapsed'){throw 'Collapse'}
 $w.Close()
 'WPF OK'
 return
}
$script:line=$p.StandardOutput.ReadLineAsync()
$timer=New-Object Windows.Threading.DispatcherTimer
$timer.Interval=[TimeSpan]::FromMilliseconds(250)
$script:next=[datetime]::MinValue
$timer.Add_Tick({
 if($p.HasExited){$Summary.Text='已断开，请重启';$timer.Stop();return}
 if($script:line.IsCompleted){
  $s=$script:line.Result
  $script:line=$p.StandardOutput.ReadLineAsync()
  if($s){render ($s|ConvertFrom-Json)}
 }
 if([datetime]::Now -ge $script:next){send 'meter';send 'quota';$script:next=[datetime]::Now.AddMinutes(5)}
})
$timer.Start()
send 'list'
try{[void]$w.ShowDialog()}finally{$timer.Stop();$writer.Close();if(!$p.WaitForExit(1200)){$p.Kill()};$p.Dispose()}
