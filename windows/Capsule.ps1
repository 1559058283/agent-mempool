param([switch]$Check)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName PresentationFramework
[xml]$layout=Get-Content (Join-Path $PSScriptRoot 'Capsule.xaml') -Raw -Encoding UTF8
$w=[Windows.Markup.XamlReader]::Load([Xml.XmlNodeReader]::new($layout))
foreach($n in 'Panel Bar Body OpenDesk Nav Status Summary Receipt Reload Fold Pin ExitButton Scroller Review ReviewTitle ReviewFilter Topics Reading Decisions Approve Reject ReviewScroll DecisionEffect'.Split(' ')){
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
 $palette=if($options.Dark){'#15181C','#23282D','#F4F6F8','#AAB4BF','#70E3CA','#173D38','#364247','#FFBF70'}else{'#F2F4F6','#FFFFFF','#192128','#57636D','#006D61','#D5ECE7','#E1E8E9','#884400'}
 $i=0
 foreach($key in 'Base Card Ink Muted Mint Wash Hover Caution'.Split(' ')){$w.Resources[$key]=[Windows.Media.BrushConverter]::new().ConvertFromString($palette[$i++])}
}
Set-Theme
$area=[Windows.SystemParameters]::WorkArea
$w.Left=$area.Right-$w.Width-20
$w.Top=$area.Top+20
$Panel.Height=[Math]::Min(552.0,$area.Height-110)
function Set-Open($open){
 if($deskWindow){return}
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
 $w.Width=if(!$open){292}elseif($Review.Visibility -eq 'Visible'){[Math]::Min(840.0,$area.Width)}else{460}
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
$readRequest=0
function send($op,$text='',$id='',$engine='basic'){
 $msg=@{op=$op;text=$text;id=$id;engine=$engine}
 if($op -in 'tasktrace','detail'){$script:readRequest++;$msg.request=$readRequest}
 if($Check){$script:lastAction=$op;return;}
 if(!$p.HasExited){$writer.WriteLine(($msg|ConvertTo-Json -Compress))}
}
function quotaText($rows){
 $parts=foreach($win in $rows){if($null -ne $win -and (!$win.resets_at -or $win.resets_at -gt [DateTimeOffset]::UtcNow.ToUnixTimeSeconds())){ $label=if($win.minutes -eq 300){'5h'}elseif($win.minutes -eq 10080){'7d'}else{"$($win.minutes)m"}; "$label $([math]::Round($win.remaining))%" }}
 if(!$parts){return '暂无读数'}
 return $parts -join '   '
}
$hideReceipt=New-Object Windows.Threading.DispatcherTimer
$hideReceipt.Interval=[TimeSpan]::FromSeconds(6)
function Clear-Receipt {
 $Receipt.Visibility='Collapsed';$hideReceipt.Stop()
 if($Status.Text -eq $Receipt.Content){$Status.Text='Mempool';$Status.ToolTip=$null}
}
$hideReceipt.Add_Tick({Clear-Receipt})
$Receipt.Add_Click({
 if($Receipt.Tag){
  $dir=Join-Path $HOME 'Downloads\Mempool'
  if($Receipt.Tag -is [string] -and $Receipt.Tag -match '^Received-[\p{L}\p{N}_ -]+$'){$dir=Join-Path $dir $Receipt.Tag}
  if(Test-Path -LiteralPath $dir -PathType Container){Invoke-Item -LiteralPath $dir}
 }
 Clear-Receipt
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
$historyDrafts=@{}
$historyPending=''
function Show-History($report){
 $Body.Children.Clear()
 $head=Add-Row $Body
 Add-Label $head '知识库使用记录' 'Ink' 15
 if($deskWindow){Add-Label $head "最近 $($report.rows.Count) 次检索" 'Muted'}else{Add-Action $head '返回概览' {Show-Page '概览'}}
 $head.Children[1].HorizontalAlignment='Right'
 if(!$report.rows.Count){
  Add-Label $Body '还没有本机检索记录'
  Add-Label $Body 'AI 通过 MCP 搜索记忆后，可在这里查看检索词和返回的笔记。' 'Muted'
  return
 }
 $filter=Add-Row $Body 4
 $names=[ordered]@{total='全部';found='有结果';empty='未找到';failed='失败'}
 foreach($key in $names.Keys){
  Add-Action $filter "$($names[$key])  $($report.stats.$key)" {
   $script:historyFilter=$this.Tag;$script:historyLimit=8;$script:historyOpen=''
   Show-History $cache.history;$Scroller.ScrollToTop()
  } $key ($historyFilter -eq $key)
 }
 $score=if($report.stats.labeled){"前 3 条找回率 $($report.stats.recall)%  ·  已标注 $($report.stats.labeled) 次"}else{'如何判断找得准不准？'}
 Add-Disclosure $Body $score '记录本机最近 100 次 MCP 搜索。先标出这次应该找到的全部笔记，再看前 3 条找回了多少。只对已标注且执行成功的检索取平均。有结果不等于答对。'
 $rows=@($report.rows|Where-Object{$historyFilter -eq 'total' -or $_.outcome -eq $historyFilter})
 if(!$rows.Count){Add-Label $Body '没有符合条件的检索' 'Muted'}
 foreach($r in ($rows|Select-Object -First $historyLimit)){
  $opened=$r.id -eq $historyOpen
  $stamp=[DateTimeOffset]::FromUnixTimeMilliseconds([long]$r.at).LocalDateTime.ToString('MM-dd HH:mm')
  $tone=if($r.failed){'Caution'}elseif($r.hits.Count){'Mint'}else{'Muted'}
  $state=if($r.failed){'调用失败'}elseif($r.hits.Count){"返回 $($r.hits.Count) 条"}else{'未找到'}
  $term=if($r.query){$r.query}else{'未记录检索词'}
  $box=Add-Card $Body
  $hdr=[Windows.Controls.StackPanel]::new()
  Add-Pair $hdr "$($r.agent)  ·  $($r.scope)  ·  AI 检索词" $stamp 'Muted'
  Add-Label $hdr $term 'Ink' 15
  if(!$opened){$hdr.Children[1].MaxHeight=44;$hdr.Children[1].TextTrimming='CharacterEllipsis'}
  $end=if($opened){'收起'}else{'查看明细'}
  Add-Pair $hdr $state $end 'Muted'
  $hdr.Children[2].Children[1].SetResourceReference([Windows.Controls.TextBlock]::ForegroundProperty,$tone)
  Add-Action $box "$($r.agent) 的检索词  $term  $state  $end" {
   $script:historyOpen=if($historyOpen -eq $this.Tag){''}else{$this.Tag}
   Show-History $cache.history
  } $r.id
  $toggle=$box.Children[0];$toggle.Content=$hdr;$toggle.HorizontalContentAlignment='Stretch';$toggle.Padding=0
  if(!$opened){continue}
  $meta=[Windows.Controls.DockPanel]::new()
  [void]$box.Children.Add($meta)
  Add-Action $meta '复制明细' {
    $item=$this.Tag
    $parts=@("$($item.agent) · $($item.session) · $($item.scope) · $($item.ms) ms",$item.query)
    foreach($hit in $item.hits){$parts+=($hit.title+[Environment]::NewLine+$hit.summary)}
    try{[Windows.Clipboard]::SetText($parts -join [Environment]::NewLine);fileNotice '已复制本次检索明细'}catch{fileNotice '复制失败，请重试'}
  } $r
  [Windows.Controls.DockPanel]::SetDock($meta.Children[0],'Right')
  Add-Label $meta "$($r.session)  ·  $($r.ms) ms" 'Muted' 12
  if($r.failed){Add-Label $box '未取得检索结果。失败不计入找回率。' 'Caution';continue}
  $rank=0
  foreach($hit in $r.hits){
   $rank++
   $title=Read-Copy $hit.title
   Add-Label $box "$rank.  $title" 'Ink' 13
   $box.Children[$box.Children.Count-1].FontWeight='SemiBold'
   if($hit.summary){Add-Label $box (Read-Copy $hit.summary) 'Muted'}
  }
  $edit=[Windows.Controls.StackPanel]::new()
  $field=Add-Field $edit '填写完整标题，漏掉的也要写。多条用 | 分隔，留空取消。' 8192
  $field.Tag=$r.id
  $field.Text=if($historyDrafts.ContainsKey($r.id)){$historyDrafts[$r.id]}else{$r.gold -join ' | '}
  $field.Add_TextChanged({$historyDrafts[$this.Tag]=$this.Text})
  Add-Action $edit '保存标注' {
    if($historyPending){return}
    $script:historyPending=$this.Tag.id
    $script:historySubmitted=$this.Tag.field.Text
    send 'history' $this.Tag.field.Text $this.Tag.id
  } @{field=$field;id=$r.id} $true
  $title=if($r.gold.Count){"本次找回 $([math]::Round(100*$r.recall))%   ·   修改标注"}else{'标注应找到的笔记'}
  Add-Disclosure $box $title $edit
 }
 if($rows.Count -gt $historyLimit){
  Add-Action $Body '显示更多记录' {$script:historyLimit+=8;Show-History $cache.history}
 }
}
function Add-Label($parent,$value,$tone='Ink',$size=13){
 $t=[Windows.Controls.TextBlock]::new()
 $t.Text=[string]$value;$t.FontSize=$size;$t.Margin='6,5';$t.TextWrapping='Wrap'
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
 $field=[Windows.Controls.TextBox]::new()
 if($label -like '搜索*'){$field.Tag=$label;$field.ToolTip=$label+'  ·  Ctrl+F'}else{Add-Label $parent $label 'Muted' 12}
 $field.MaxLength=$max
 [Windows.Automation.AutomationProperties]::SetName($field,$label)
 [void]$parent.Children.Add($field)
 return $field
}
$cache=@{}
$page='概览'
$sub=''
$staged=''
$transferNote=''
$holding=$false
$askBusy=$false
$sending=$false
function Add-Bar($parent,$percent){
 $track=[Windows.Controls.Border]::new()
 $track.Margin='6,2,6,4';$track.Height=4;$track.CornerRadius=2
 $track.SetResourceReference([Windows.Controls.Border]::BackgroundProperty,'Hover')
 $fill=[Windows.Controls.Border]::new()
 $fill.HorizontalAlignment='Left';$fill.CornerRadius=2
 $fill.SetResourceReference([Windows.Controls.Border]::BackgroundProperty,'Mint')
 $track.Tag=[Math]::Max(0,[Math]::Min(100,[int]$percent));$track.Child=$fill
 $track.Add_SizeChanged({$this.Child.Width=$this.ActualWidth*$this.Tag/100})
 [void]$parent.Children.Add($track)
}
function Add-Pair($parent,$title,$detail,$tone='Mint'){
 $row=[Windows.Controls.DockPanel]::new()
 [void]$parent.Children.Add($row)
 Add-Label $row $detail $tone 13
 [Windows.Controls.DockPanel]::SetDock($row.Children[0],'Right')
 Add-Label $row $title 'Ink' 13
 $row.Children[1].FontWeight='SemiBold'
}
function Show-Sessions {
 Show-Page '工作台' '时间线'
}
function Show-Meter {
 $v=$cache.meter
 $q=$cache.quota
 $readings=@{Codex=$v.codex;Claude=$v.claude;Antigravity=@()}
 if($q.state -eq 'ready'){$readings.Antigravity=@(foreach($b in $q.snapshot.buckets){$b.windows})}
 $Summary.Text='Mempool'
 $now=[DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
 $valid=@{}
 foreach($name in 'Codex','Claude','Antigravity'){
  $valid[$name]=@($readings[$name]|Where-Object{$_ -and (!$_.resets_at -or $_.resets_at -gt $now)}|Sort-Object minutes -Descending)
  if($options[$name] -and $valid[$name].Count -and $Summary.Text -eq 'Mempool'){$Summary.Text="$name   $(quotaText $valid[$name])"}
 }
 if($page -ne '概览' -or $sub){return}
 $Body.Children.Clear()
 $active=@($v.tasks|Where-Object{$_ -and !$_.done}).Count
 $state=if(!$v){'正在读取会话'}elseif($active){"●  $active 项运行中"}else{'●  当前空闲'}
 $today=if($options.Total -and $v){'今日输出  {0:N0}  Token' -f [long]$v.output}else{''}
 $bar=Add-Card $Body
 $bar.Parent.SetResourceReference([Windows.Controls.Border]::BackgroundProperty,'Wash')
 $bar.Parent.Padding=3
 Add-Pair $bar $state $today 'Ink'
 $row=Add-Row $Body
 Add-Label $row '最近会话' 'Ink' 15
 Add-Action $row '全部会话  ›' {Show-Sessions}
 $row.Children[1].HorizontalAlignment='Right'
 foreach($t in @($v.tasks|Select-Object -First 3)){
  if(!$t){continue}
  $box=Add-Card $Body
  $name=switch($t.client){codex{'Codex'} claude{'Claude Code'} antigravity{'Antigravity'} default{[string]$t.client}}
  $title=if($t.title){$t.title}else{"$name 会话"}
  $state=if($t.done){'已完成'}elseif($null -ne $t.percent){"运行中  $($t.percent)%"}else{'运行中'}
  Add-Pair $box $title $state $(if($t.done){'Muted'}else{'Mint'})
  $heading=$box.Children[0].Children[1]
  $heading.TextWrapping='NoWrap';$heading.TextTrimming='CharacterEllipsis';$heading.ToolTip=$title
  $duration=''
  if($t.start -gt 0 -and $t.at -ge $t.start){
   $elapsed=[Math]::Max(1.0,($t.at-$t.start)/1000)
   $duration='{0:N1} t/s   {1}:{2:00}' -f ($t.output/$elapsed),[Math]::Floor($elapsed/60),([int][Math]::Floor($elapsed)%60)
  }
  Add-Pair $box $name $duration 'Muted'
  if(!$t.done -and $null -ne $t.percent){Add-Bar $box $t.percent}
 }
 $row=Add-Row $Body
 Add-Label $row '剩余额度' 'Ink' 15
 Add-Action $row '管理显示' {Show-Page '概览' '管理显示'} $null $true
 $row.Children[1].HorizontalAlignment='Right'
 $visible=@('Codex','Claude','Antigravity'|Where-Object{$options[$_]})
 if($visible.Count){$grid=Add-Row $Body $visible.Count}
 foreach($name in $visible){
  Add-Action $grid $name {
   $script:expandedMeter=if($expandedMeter -ne $this.Tag){$this.Tag}else{''}
   Show-Meter
  } $name
  $btn=$grid.Children[$grid.Children.Count-1]
  $btn.Padding='3,5';$btn.HorizontalContentAlignment='Stretch'
  $btn.SetResourceReference([Windows.Controls.Button]::BackgroundProperty,$(if($expandedMeter -eq $name){'Wash'}else{'Card'}))
  $tile=[Windows.Controls.StackPanel]::new();$btn.Content=$tile
  Add-Label $tile "$name  ›"
  $tile.Children[0].FontWeight='SemiBold'
  $first=$valid[$name][0]
  if($first){
   $remaining=[math]::Round($first.remaining)
   $period=switch($first.minutes){300{'5 小时'} 10080{'7 天'} default{"$($first.minutes) 分"}}
   Add-Pair $tile "$remaining%" $period 'Muted'
   Add-Bar $tile $remaining
   if($first.resets_at){
    $span=[TimeSpan]::FromSeconds($first.resets_at-$now)
    $reset=if($span.Days){"$($span.Days)天$($span.Hours)小时"}else{"$($span.Hours)小时$($span.Minutes)分"}
    Add-Label $tile "$reset 后重置" 'Muted' 12
   }
  }else{Add-Label $tile '暂无读数' 'Muted'}
 }
 if($expandedMeter -and $options[$expandedMeter]){
  $box=Add-Card $Body
  if($expandedMeter -eq 'Antigravity'){
   if($q.state -ne 'ready'){Add-Label $box '请检查 agy 登录' 'Muted'}
   else{foreach($b in $q.snapshot.buckets){Add-Pair $box $b.name (quotaText $b.windows)}}
  }else{
   Add-Pair $box $expandedMeter (quotaText $valid[$expandedMeter])
   if($options.Total){Add-Pair $box '今日总用量' ('{0:N0} Token' -f $(if($expandedMeter -eq 'Claude'){$v.claudeTokens}else{$v.tokens})) 'Muted'}
  }
 }
 Add-Action $Body '知识库使用记录   ›' {Show-Page '使用记录'}
 if($cache.reviewCount){Add-Action $Body "$($cache.reviewCount) 条记忆建议待审核  ›" {Show-Page '记忆' '审核'} $null $true}
}
function Show-Settings {
 $head=Add-Row $Body
 Add-Action $head '‹  返回概览' {Show-Page '概览'}
 $head.Children[0].HorizontalAlignment='Left'
 Add-Label $head "Windows 预览版  $version" 'Muted' 12
 $head.Children[1].HorizontalAlignment='Right'
 $box=Add-Card $Body
 Add-Label $box '多 AI 协作' 'Ink' 15
 Add-Label $box '先看任务，或为每一步分配本机 AI。扫描不会启动模型。' 'Muted'
 $row=Add-Row $box
 Add-Action $row $(if($deskWindow){'查看任务看板'}else{'打开大工作台'}) {if($deskWindow){Show-Page '工作台'}else{Open-Workbench}}
 $row.Children[0].Style=$w.Resources['PrimaryAction']
 Add-Action $row '扫描与分配 AI' {Show-Page '工作台';Open-Nodes -people $true} $null $true
 Add-Label $Body '显示与外观' 'Ink' 15
 $box=Add-Card $Body
 foreach($k in 'Codex','Claude','Antigravity','Total','Dark'){
  $c=[Windows.Controls.CheckBox]::new()
  $c.Content=switch($k){Total{'今日用量'} Dark{'深色外观'} Claude{'Claude Code'} default{$k}}
  $c.Tag=$k;$c.IsChecked=$options[$k]
  $c.Add_Click({$options[$this.Tag]=$this.IsChecked;Set-Theme;Save-Options;Show-Meter})
  [void]$box.Children.Add($c)
 }
 $updates=[Windows.Controls.DockPanel]::new()
 $updates.Margin='4,6'
 [void]$Body.Children.Add($updates)
 Add-Action $updates '发布页 ↗' {Start-Process 'https://github.com/1559058283/agent-mempool/releases/latest'} $null $true
 Add-Action $updates '检查更新' {
  $cache.checking=$true;$cache.latest=$null;$cache.updateError=$false
  Show-Update
  send 'update'
 }
 foreach($btn in $updates.Children){[Windows.Controls.DockPanel]::SetDock($btn,'Right')}
 Add-Label $updates ''
 $script:versionCheck=$updates.Children[1]
 $script:versionStatus=$updates.Children[2]
 $versionStatus.VerticalAlignment='Center'
 Show-Update
}
function Show-Update {
 if($page -ne '概览' -or $sub -ne '管理显示'){return}
 $versionCheck.IsEnabled=!$cache.checking
 $newer=$cache.latest -and [version]$cache.latest -gt [version]$version
 $versionStatus.Text=if($cache.checking){'正在查询 GitHub…'}
 elseif($cache.updateError){'未能检查，可查看发布页'}
 elseif($newer){"可下载新版 $($cache.latest)"}
 elseif($cache.latest){'已是最新版本'}
 else{'软件更新'}
 $tone=if($newer){'Mint'}elseif($cache.updateError){'Caution'}else{'Ink'}
 $versionStatus.SetResourceReference([Windows.Controls.TextBlock]::ForegroundProperty,$tone)
}
function Read-Copy($value){
 return (([string]$value -replace '(?is)<ADDITIONAL_METADATA\b.*$','' -replace '(?m)^\s*(?:#{1,6}\s+|[-*]\s+|\d+\.\s+)','' -replace '\*\*|`|</?(USER_REQUEST|ADDITIONAL_METADATA)>','' -replace '\[([^\]]+)\]\([^)]+\)','$1').Trim())
}
function Add-Disclosure($parent,$label,$text){
 $exp=[Windows.Controls.Expander]::new()
 $exp.Header=$label;$exp.Margin='0,2'
 $exp.SetResourceReference([Windows.Controls.Control]::ForegroundProperty,'Muted')
 $wrap=[Windows.Controls.StackPanel]::new()
 if($text -is [Windows.UIElement]){[void]$wrap.Children.Add($text)}else{Add-Label $wrap $text}
 $exp.Content=$wrap;[void]$parent.Children.Add($exp)
}
function Add-ReviewFact($label,$value){
 $line=[Windows.Controls.DockPanel]::new()
 [void]$Reading.Children.Add($line)
 $tone=if($label -in '风险','风险提示','不适用','例外','限制','注意','注意事项'){'Caution'}else{'Muted'}
 Add-Label $line $label $tone
 $line.Children[0].Width=76;$line.Children[0].FontWeight='SemiBold'
 Add-Label $line $value
}
function Show-Topics {
 $Topics.Children.Clear();$Reading.Children.Clear();$ReviewScroll.ScrollToTop()
 $items=@($cache.reviews|Where-Object{$_ -and ("$($_.title) $($_.repo) $($_.body)").IndexOf($ReviewFilter.Text.Trim(),[StringComparison]::OrdinalIgnoreCase) -ge 0})
 $ReviewTitle.Text="记忆建议  ·  $($items.Count)"
 $Decisions.Visibility='Collapsed';$DecisionEffect.Text=''
 if(!$items.Count){
  Add-Label $Reading $(if($ReviewFilter.Text){'没有匹配的建议'}else{'暂无待审核建议'}) 'Muted'
  return
 }
 if($items.id -notcontains $selectedDraft){$script:selectedDraft=$items[0].id}
 $labels=@{PRUNE='停用旧卡';SUPERSEDE='替换旧卡';UPDATE_CARD='更新旧卡';ADD_RULE='写入记忆'}
 foreach($item in $items){
  $selected=$item.id -eq $selectedDraft
  $topic=Read-Copy $item.title
  if($topic.Length -gt 42){$topic=$topic.Substring(0,42)+'…'}
  Add-Action $Topics $topic {$script:selectedDraft=$this.Tag;Show-Topics} $item.id $selected "$($labels[$item.action])  ·  $($item.repo)"
  if($selected){$d=$item}
 }
 $meta=if($d.verified){'已定位源码'}elseif($d.evidence.Count){'请核对证据'}else{'无附加证据'}
 Add-Pair $Reading $(if($d.repo){$d.repo}else{'个人知识库'}) $meta 'Muted'
 $copy=Read-Copy $d.body
 $title=Read-Copy $d.title
 $parts=@($copy -split '[。\r\n]'|ForEach-Object{$_.Trim()}|Where-Object{$_})
 $lead=$null
 $kind='会话摘录'
 if($d.action -eq 'PRUNE'){$lead=$title;$kind='拟停用'}
 else{
  $match=[regex]::Match($copy,'(?:^|[。\r\n])\s*(?:核心)?结论(?:[：:]|\s*\r?\n)\s*([^。\r\n]+)')
  if($match.Success){$lead=$match.Groups[1].Value.Trim();$kind='结论'}
  elseif($parts.Count){$lead=$parts[0]}
  else{$lead=$title;$kind='主题'}
 }
 if($title -and $title -ne $lead -and $title.Length -le 42){Add-Label $Reading $title 'Ink' 15}
 $change=$d.before -and $d.action -in 'SUPERSEDE','UPDATE_CARD'
 if($change){
  $pair=Add-Row $Reading
  $old=Add-Card $pair
  $old.Parent.SetResourceReference([Windows.Controls.Border]::BackgroundProperty,'Base')
  $old.Parent.Margin='0,0,4,0'
  Add-Label $old '原记忆' 'Muted'
  $before=Read-Copy $d.before
  $preview=($before -replace '\s+',' ')
  $length=[Globalization.StringInfo]::new($preview)
  if($length.LengthInTextElements -gt 66) {
   Add-Label $old ($length.SubstringByTextElements(0,66)+'…')
   Add-Disclosure $Reading '展开原记忆' $before
  }else{Add-Label $old $before}
  $box=Add-Card $pair
  $box.Parent.Margin='4,0,0,0'
 }else{$box=Add-Card $Reading}
 $box.Parent.SetResourceReference([Windows.Controls.Border]::BackgroundProperty,'Wash')
 Add-Label $box $(if($change){'建议改为'}else{$kind}) 'Mint'
 Add-Label $box $lead 'Ink' 15
 $supplement=@()
 $seen=@{}
 foreach($text in @($lead,$title)){if($text){$seen[($text -replace '\s+','')]=$true}}
 foreach($part in $parts){
  if(($part -replace '^(核心)?结论[：:]\s*','') -eq $lead -or $part -match '^(核心)?结论[：:]?$'){continue}
  $name='';$value=$part
  if($part -match '^(适用条件|适用范围|条件|前提|限制|不适用|例外|风险|风险提示|注意|注意事项|原因|根因|依据|验证)[：:]\s*(.+)$'){
   $name=$Matches[1];$value=$Matches[2]
  }
  $key=$value -replace '\s+',''
  if(!$name -and $seen[$key]){continue}
  $seen[$key]=$true
  if($name){Add-ReviewFact $name $value}else{$supplement+=$part}
 }
 $why=Read-Copy $d.reason
 if($why -and !$why.StartsWith('本机自动摘录') -and !$seen[($why -replace '\s+','')] -and !$copy.Contains($why)){Add-ReviewFact '调整目的' $why}
 if($supplement.Count){Add-ReviewFact '补充说明' ($supplement -join '。')}
 if($d.before -and !$change){
  if($d.action -eq 'PRUNE'){Add-Label $Reading '原记忆' 'Muted';Add-Label $Reading (Read-Copy $d.before)}
  else{Add-Disclosure $Reading '相关记忆 · 保留原文' (Read-Copy $d.before)}
 }
 if($d.evidence.Count){Add-Disclosure $Reading "查看证据 · $($d.evidence.Count)" ($d.evidence -join "`n")}
 Add-Disclosure $Reading '核对原文' "$($d.title)`n$($d.body)`n$($d.reason)"
 $DecisionEffect.Text=switch($d.action){
  'SUPERSEDE' {'新记忆将替代旧卡，旧卡保留但不再默认检索。'}
  'PRUNE' {'停用后保留原文，默认检索将跳过它。'}
  'UPDATE_CARD' {'确认后更新原记忆。'}
  default {'新增一条记忆，保留现有内容。'}
 }
 $Approve.Content=$labels[$d.action];$Approve.Tag=$d.id;$Reject.Tag=$d.id
 $Decisions.Visibility='Visible';$Decisions.IsEnabled=!$deciding
}
function Decide-Memory($key,$intent){
 if($deciding -or !$key -or $key -ne $selectedDraft){return}
 $title=($cache.reviews|Where-Object{$_.id -eq $key}).title
 $verb=if($intent -eq 'approve'){$Approve.Content}else{'丢弃建议'}
 $script:choosing=$true
 try{
  if([Windows.MessageBox]::Show($w,"$verb「$title」？",'确认审核','YesNo','Question','No') -ne 'Yes'){return}
  $script:deciding=$true;$Decisions.IsEnabled=$false
  send 'decide' $intent $key
 }finally{$script:choosing=$false}
}
$Approve.Add_Click({Decide-Memory $this.Tag 'approve'})
$Reject.Add_Click({Decide-Memory $this.Tag 'reject'})
$ReviewFilter.Add_TextChanged({Show-Topics})
$linkIcons=[ordered]@{
 '业务后台'='M1,1 H7 V7 H1 Z M11,1 H17 V7 H11 Z M1,11 H7 V17 H1 Z M11,11 H17 V17 H11 Z'
 '日志与监控'='M1,10 H5 L8,1 11,17 14,7 16,10 H19'
 '需求与文档'='M2,1 H11 L16,6 V19 H2 Z M11,1 V6 H16 M5,10 H13 M5,14 H10'
 '代码与发布'='M6,3 L1,8 6,13 M13,3 L18,8 13,13 M11,1 L8,15'
 '数据查询'='M1,4 C1,0 17,0 17,4 C17,8 1,8 1,4 V15 C1,19 17,19 17,15 V4 M1,9 C1,13 17,13 17,9'
 'AI 工具'='M8,4 Q9,11 15,11 Q9,11 8,18 Q7,11 1,11 Q7,11 8,4 Z M15,1 V7 M12,4 H18'
}
function Show-Note($doc){
 $note=$cache.notes|Where-Object{$_.id -eq $noteID}|Select-Object -First 1
 if(!$note){return}
 if($deskWindow){$box=$inspector;$sideScroll.ScrollToTop()}else{$box=$results;$Scroller.ScrollToTop()}
 $box.Children.Clear()
 if(!$deskWindow){Add-Action $box '‹  返回笔记' {$script:noteID='';Show-Results}}
 Add-Label $box $note.repo 'Muted' 12
 Add-Label $box $note.title 'Ink' 15
 if(!$doc){Add-Label $box '正在读取正文…' 'Muted';return}
 if(!$doc.blocks){
  Add-Label $box $(if($doc.body){$doc.body}else{'这条笔记没有正文'})
  return
 }
 foreach($block in $doc.blocks){
  $lead=!$block.code -and $block.label -in '结论','核心结论'
  $tone=if($lead){'Mint'}elseif(!$block.code -and $block.label -in '风险','限制','注意'){'Caution'}else{'Muted'}
  $section=[Windows.Controls.StackPanel]::new()
  $section.Margin='0,10,0,0'
  if($lead -or $block.code){
   $card=[Windows.Controls.Border]::new()
   $card.CornerRadius=10;$card.Padding=7;$card.Margin='0,12,0,0'
   $card.SetResourceReference([Windows.Controls.Border]::BackgroundProperty,$(if($lead){'Wash'}else{'Hover'}))
   $section.Margin=0;$card.Child=$section;[void]$box.Children.Add($card)
  }else{[void]$box.Children.Add($section)}
  if($block.label){
   Add-Label $section $block.label $tone
   $section.Children[0].FontWeight='SemiBold'
  }
  if($block.text){
   Add-Label $section $block.text
   $text=$section.Children[$section.Children.Count-1]
   $text.LineHeight=21
   if($block.code){$text.FontFamily='Consolas'}
  }
 }
}
function Show-Library {
 $isLink=$page -eq '链接'
 $choices=if($isLink){'分类','专题'}else{'我的笔记','写笔记','会话归档'}
 if(!$sub){$script:sub=$choices[0]}
 if(!$isLink){
  Add-Action $Body "记忆审核  ·  $([int]$cache.reviewCount)   ›" {Show-Page '记忆' '审核'} $null $true
 }
 if($isLink){
  $script:searchBox=Add-Field $Body $(if($sub -eq '从会话收录'){'搜索待收录的链接'}else{'搜索名称、网址或专题'})
  $searchBox.Height=34
  if($sub -eq '从会话收录'){
   Add-Action $Body '‹  返回分类' {Show-Page '链接'}
  }else{
   $row=Add-Row $Body
  }
 }else{$row=Add-Row $Body 3}
 if($sub -ne '从会话收录'){
  foreach($x in $choices){Add-Action $row $x {Show-Page $page $this.Tag} $x ($sub -eq $x)}
 }
 if($sub -eq '写笔记'){
  $script:note=Add-Field $Body '仅保存到个人知识库 · 最多 1000 字' 1000
  $note.AcceptsReturn=$true;$note.TextWrapping='Wrap';$note.Height=150;$note.VerticalScrollBarVisibility='Auto'
  $note.Text=$script:draft
  $note.Add_TextChanged({$script:draft=$this.Text})
  Add-Action $Body '保存笔记' {if($note.Text.Trim()){send 'save' $note.Text}} $null $true
  return
 }
 $script:sourceKey=switch($sub){'从会话收录'{'suggest'} '会话归档'{'scan'} '我的笔记'{'notes'} default{'links'}}
 if(!$isLink){$script:searchBox=Add-Field $Body '搜索标题或来源'}
 $script:results=[Windows.Controls.StackPanel]::new()
 [void]$Body.Children.Add($results)
 $searchBox.Add_TextChanged({$script:section='';$script:limit=24;Show-Results})
 $script:limit=24
 Show-Results
 if(!$Check){send $sourceKey}
}
function Show-Results {
 $script:editingLink=$false
 $results.Children.Clear()
 if(!$cache.ContainsKey($sourceKey)){Add-Label $results '正在读取本机内容…' 'Muted';return}
 $term=$searchBox.Text.Trim().ToLowerInvariant()
 $rows=@($cache[$sourceKey]|Where-Object{
  $_ -and (!$term -or "$($_.title) $($_.site) $($_.repo) $($_.client) $($_.group)".ToLowerInvariant().Contains($term) -or
    ($page -eq '链接' -and "$($_.url) $($options['topic'+$_.key])".ToLowerInvariant().Contains($term)))
 })
 if($sourceKey -eq 'notes' -and $noteID -and (!$deskWindow -or $rows.id -notcontains $noteID)){
  $script:noteID='';Reset-Inspector
 }
 if($sourceKey -eq 'links'){
  $rows=@($rows|Sort-Object -Property { [bool]$options['pin'+$_.key] },{ [int]$options['use'+$_.key] } -Descending)
  $groups=@($rows|Group-Object -Property {if($sub -eq '专题'){if($options['topic'+$_.key]){$options['topic'+$_.key]}else{'未分组'}}else{$_.group}})
  if(!$term -and !$section){
   $header=[Windows.Controls.DockPanel]::new()
   [void]$results.Children.Add($header)
   Add-Action $header '从会话收录' {Show-Page '链接' '从会话收录'}
   [Windows.Controls.DockPanel]::SetDock($header.Children[0],'Right')
   $header.Children[0].SetResourceReference([Windows.Controls.Button]::ForegroundProperty,'Mint')
   Add-Label $header $(if($sub -eq '专题'){'我的专题'}else{'全部分类'}) 'Ink'
   $header.Children[1].VerticalAlignment='Center';$header.Children[1].FontWeight='SemiBold'
   if(!$groups.Count){Add-Label $results '还没有链接。可以从已归档的会话中挑选。' 'Muted';return}
   if($sub -eq '专题' -and !$rows.Where({$options['topic'+$_.key]}).Count){
    Add-Label $results '打开链接旁的「···」，输入专题名即可归组。' 'Muted' 12
   }
   $grid=Add-Row $results 2
   if($sub -eq '分类'){
    $order=@($linkIcons.Keys)+'其他'
    $groups=$groups|Sort-Object {[array]::IndexOf($order,$_.Name)}
   }else{$groups=$groups|Sort-Object Name}
   foreach($g in $groups){
    $sample=($g.Group|Select-Object -First 2|ForEach-Object{$_.title}) -join ' · '
    $icon=if($sub -eq '分类' -and $linkIcons[$g.Name]){$linkIcons[$g.Name]}else{'M1,3 H7 L9,6 H17 V16 H1 Z'}
    $label="$($g.Name) · $($g.Count) 项 · $sample"
    Add-Action $grid $label {$script:section=$this.Tag;Show-Results} $g.Name
    $entry=$grid.Children[$grid.Children.Count-1]
    $entry.HorizontalContentAlignment='Stretch';$entry.ToolTip=$label
    $entry.SetResourceReference([Windows.Controls.Button]::BackgroundProperty,'Card')
    $entry.ContentTemplate=$w.Resources['LinkGroup']
    $entry.Content=@{title=$g.Name;amount="$($g.Count) 项";sample=$sample;icon=$icon}
   }
   return
  }
  if($section){
   Add-Action $results "‹  $section" {$script:section='';Show-Results}
   $rows=@($groups|Where-Object Name -eq $section|ForEach-Object{$_.Group})
  }
 }
 if(!$rows.Count){
  if($term){
   Add-Label $results '未找到匹配项，请换个关键词。' 'Muted'
   Add-Action $results '清空搜索' {$searchBox.Clear();[void]$searchBox.Focus()}
   return
  }
  $msg=switch($sourceKey){links{'该分组已没有链接。'} suggest{'已归档的会话里没有新的可收录链接。'} notes{'没有匹配的笔记。可先写一条个人笔记。'} scan{'没有匹配的本机会话。'}}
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
   notes {
    Add-Action $results $r.title {
     $script:noteID=$this.Tag.id
     if($deskWindow){
      foreach($entry in $results.Children){
       if($entry.Tag.id){$entry.SetResourceReference([Windows.Controls.Button]::BackgroundProperty,$(if($entry.Tag.id -eq $noteID){'Wash'}else{'Card'}))}
      }
     }
     Show-Note $null
     send 'detail' '' $noteID
    } $r ($r.id -eq $noteID) $r.repo
   }
   scan {Add-Action $results $r.title {
    if([Windows.MessageBox]::Show($w,'仅将选中的会话归档到本机，不调用模型。','确认归档','YesNo','Question','No') -eq 'Yes'){send 'archive' '' $this.Tag.id}
   } $r $false "$($r.client)  ·  $($r.day)  ·  归档到本机"}
  }
 }
 if($rows.Count -gt $limit){Add-Action $results '显示更多' {$script:limit+=24;Show-Results}}
}
function Show-LinkDetail($link){
 $script:editingLink=$true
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
function Pick-File {
 if($sending){return}
 $script:choosing=$true
 try{
  $dlg=New-Object Microsoft.Win32.OpenFileDialog
  if($dlg.ShowDialog($w)){Set-Staged $dlg.FileName}
 }finally{$script:choosing=$false}
}
function Show-People {
 if(!$sub){$script:sub='联系人'}
 $row=Add-Row $Body
 foreach($mode in '联系人','传文件'){Add-Action $row $mode {Show-Page '同事' $this.Tag} $mode ($sub -eq $mode)}
 if($sub -eq '传文件'){
  $box=Add-Card $Body
  if($staged){
   $name=[IO.Path]::GetFileName($staged)
   $line=[Windows.Controls.DockPanel]::new()
   [void]$box.Children.Add($line)
   if(!$sending){
    Add-Action $line '移除' {$script:staged='';$script:transferNote='';Show-Page '同事' '传文件'}
    Add-Action $line '更换文件' {Pick-File} $null $true
    foreach($action in $line.Children){[Windows.Controls.DockPanel]::SetDock($action,'Right')}
   }
   Add-Label $line $name 'Ink' 15
   if($transferNote){Add-Label $box $transferNote $(if($sending){'Mint'}else{'Caution'})}
  }else{
   $line=[Windows.Controls.DockPanel]::new()
   [void]$box.Children.Add($line)
   Add-Action $line '选择文件' {Pick-File}
   $line.Children[0].Style=$w.Resources['PrimaryAction']
   [Windows.Controls.DockPanel]::SetDock($line.Children[0],'Right')
   Add-Label $line '拖入文件或 Skill 文件夹' 'Ink' 15
   Add-Label $box '每次 1 项 · 最大 16 MiB · 收件后不会自动运行' 'Muted' 12
  }

 }else{
  $head=Add-Row $Body
  Add-Label $head '我的同事' 'Ink' 15
  Add-Action $head '双向查询记录' {$script:sub='记录';Show-Receipts;send 'list'}
  $head.Children[1].HorizontalAlignment='Right'
  $card=Add-Card $Body
  $script:invite=[Windows.Controls.Expander]::new()
  $invite.Header='用连接码添加同事'
  $invite.SetResourceReference([Windows.Controls.Control]::ForegroundProperty,'Ink')
  $invite.IsExpanded=!$cache.list.Count -or $connecting
  $box=[Windows.Controls.StackPanel]::new()
  $invite.Content=$box
  [void]$card.Children.Add($invite)
  Add-Label $box '粘贴对方发来的完整连接码，双方核对校验码后连接。' 'Muted'
  $line=[Windows.Controls.DockPanel]::new()
  [void]$box.Children.Add($line)
  Add-Action $line '连接' {
   if($connecting -or !$codeBox.Password.Trim()){return}
   $script:connecting=$true
   send 'connect' $codeBox.Password.Trim()
   $codeBox.Clear()
   $codeBox.IsEnabled=$false
   $Status.Text='等待双方核对…'
  } $null $true
  $script:joinButton=$line.Children[0]
  $joinButton.IsEnabled=$false
  [Windows.Controls.DockPanel]::SetDock($joinButton,'Right')
  $script:codeBox=[Windows.Controls.PasswordBox]::new()
  $codeBox.MaxLength=128;$codeBox.IsEnabled=!$connecting
  [Windows.Automation.AutomationProperties]::SetName($codeBox,'同事的连接码')
  $codeBox.Add_PasswordChanged({$joinButton.IsEnabled=!$connecting -and $this.SecurePassword.Length -gt 0})
  $codeBox.Add_KeyDown({if($_.Key -eq 'Return' -and $joinButton.IsEnabled){
   $_.Handled=$true
   $joinButton.RaiseEvent([Windows.RoutedEventArgs]::new([Windows.Controls.Button]::ClickEvent))
  }})
  [void]$line.Children.Add($codeBox)
  Add-Label $box '只连接可信同事。绑定后自动接收文件，知识库由双方分别授权。' 'Muted' 12
 }
 $script:people=[Windows.Controls.StackPanel]::new()
 [void]$Body.Children.Add($people)
 Show-Roster
 if($sub -eq '传文件'){
  Add-Action $Body '按同事查看文件' {
   $dir=Join-Path $HOME 'Downloads\Mempool'
   if(Test-Path -LiteralPath $dir){Invoke-Item -LiteralPath $dir}else{fileNotice '还没有收到文件'}
  }
  $Body.Children[$Body.Children.Count-1].HorizontalAlignment='Left'
 }
}
$scopeNames=[ordered]@{project='项目笔记';personal='个人笔记';hot='任务快照';cold='归档会话'}
$engineNames=[ordered]@{'local-bm25'='BM25';xerj='Xerj';sag2='SAG2';fts5='FTS5';minisearch='MiniSearch'}
function Save-Share($peer,$action,$keys,$warning){
 if($sharing){fileNotice '正在保存，请稍候';return}
 if($warning){
  $script:choosing=$true
  try{
   if([Windows.MessageBox]::Show($w,"$($peer.label) · $($peer.id)`n$warning",'确认共享设置','YesNo','Question','No') -ne 'Yes'){return}
  }finally{$script:choosing=$false}
 }
 $script:sharing=$true
 send 'sharing' (@{action=$action;keys=@($keys|Where-Object{$_})}|ConvertTo-Json -Compress) $peer.id
}
function Add-Preference($parent,$label,$checked,$data,$handler){
 $c=[Windows.Controls.CheckBox]::new()
 $c.Tag=$data;$c.Content=$label;$c.IsChecked=[bool]$checked
 $c.Add_Click($handler)
 [void]$parent.Children.Add($c)
}
function Show-Share($peer){
 $expanded=$sub -eq '权限' -and $peerID -eq $peer.id -and $shareEngines.IsExpanded
 $script:sub='权限';$script:peerID=$peer.id
 $Body.Children.Clear()
 Add-Action $Body '‹  返回联系人' {Show-Page '同事'}
 $Body.Children[0].HorizontalAlignment='Left'
 Add-Label $Body "$($peer.label) · 共享设置" 'Ink' 15
 $box=Add-Card $Body
 $layers=@($scopeNames.Keys|Where-Object{$peer.layers -contains $_})
 $all=$layers.Count -eq $scopeNames.Count
 $scope=if($all){'全部知识库'}elseif($layers.Count){"已开放 $($layers.Count) 类"}elseif($peer.selected){'仅指定笔记'}else{'未开放'}
 Add-Pair $box '对方查我的知识库' $scope $(if($layers.Count -or $peer.selected){'Mint'}else{'Muted'})
 Add-Preference $box '向对方开放全部知识库' $all $peer {
  $open=$this.IsChecked;$this.IsChecked=!$open
  if($open){Save-Share $this.Tag 'scope-layers' $scopeNames.Keys '允许查询全部项目和个人笔记、任务快照及归档会话，包含后续新增内容。确认开放吗？'}
  else{Save-Share $this.Tag 'scope-none' @() '收回所有知识库查询权限，包括已选笔记。保留文件传输。'}
 }
 $grid=Add-Row $box
 foreach($key in $scopeNames.Keys){
  $title=if($layers -contains $key){"✓  $($scopeNames[$key])"}else{$scopeNames[$key]}
  Add-Action $grid $title {
   $r=$this.Tag.peer;$k=$this.Tag.key
   $picks=if($r.layers -contains $k){@($r.layers|Where-Object{$_ -ne $k})}else{@($r.layers)+$k}
   $warning=if($r.layers -notcontains $k){"向对方开放「$($scopeNames[$k])」，包含后续新增内容。"}else{"取消共享「$($scopeNames[$k])」？"}
   Save-Share $r 'scope-layers' $picks $warning
  } @{peer=$peer;key=$key} ($peer.layers -contains $key)
 }
 if($peer.selected){Add-Label $box "单独授权的笔记 · $($peer.selected) 条" 'Muted'}
 if($peer.selected -or $peer.layers.Count){Add-Action $box '收回全部共享' {Save-Share $this.Tag 'scope-none' @() '收回包括单独授权笔记在内的全部共享？'} $peer}
 $enabled=if($null -eq $peer.engines){$engineNames.Keys}else{$peer.engines}
 $enginePanel=[Windows.Controls.StackPanel]::new()
 $grid=Add-Row $enginePanel
 foreach($key in $engineNames.Keys){
  $checked=$enabled -contains $key
  $title=if($checked){"✓  $($engineNames[$key])"}else{$engineNames[$key]}
  Add-Action $grid $title {
   $k=$this.Tag.key;$old=$this.Tag.enabled
   $picks=if($old -contains $k){@($old|Where-Object{$_ -ne $k})}else{@($old)+$k}
   Save-Share $this.Tag.peer 'engines-set' $picks ''
  } @{peer=$peer;key=$key;enabled=@($enabled)} $checked
 }
 Add-Label $enginePanel '仅开放已选且本机可用的引擎，关键词检索始终可用。' 'Muted' 12
 $summary=if($enabled.Count){"已选 $($enabled.Count) 项"}else{'仅关键词'}
 Add-Disclosure $box "允许对方使用的检索引擎 · $summary" $enginePanel
 $script:shareEngines=$box.Children[$box.Children.Count-1]
 $shareEngines.IsExpanded=$expanded
 Add-Preference $box '允许对方使用 Zev 评分' $peer.peerZev $peer {
  $open=$this.IsChecked;$this.IsChecked=!$open
  if($open){Save-Share $this.Tag 'zev-on' @() '问题和授权片段可能发送到云端并产生费用，允许使用 Zev 吗？'}
  else{Save-Share $this.Tag 'zev-off' @() ''}
 }
 $zev=$box.Children[$box.Children.Count-1]
 $zev.IsEnabled=$peer.peerZev -or (($enabled -contains 'sag2') -and ($layers.Count -or $peer.selected))
 if(!$zev.IsEnabled){Add-Label $box '需先开放笔记并选择 SAG2。' 'Muted' 12}
 $box=Add-Card $Body
 Add-Pair $box '我查对方的知识库' $(if($peer.canAsk){'已授权查询'}else{'对方尚未授权'}) 'Muted'
 Add-Preference $box '允许对方记录我的脱敏提问' $peer.auditQuestion $peer {
  $open=$this.IsChecked;$this.IsChecked=!$open
  if($open){Save-Share $this.Tag 'audit-on' @() '允许对方保存后续脱敏提问？'}
  else{Save-Share $this.Tag 'audit-off' @() ''}
 }
 $box.Children[$box.Children.Count-1].IsEnabled=$peer.canAsk -or $peer.auditQuestion
 Add-Preference $box '后端问题优先查这位同事' $peer.backendDefault $peer {
  $open=$this.IsChecked;$this.IsChecked=!$open
  if($open){Save-Share $this.Tag 'backend-on' @() '向这位同事发送相关的后端知识查询？'}
  else{Save-Share $this.Tag 'backend-off' @() ''}
 }
 $box.Children[$box.Children.Count-1].IsEnabled=$peer.canAsk -or $peer.backendDefault
}
function Show-Roster {
 $people.Children.Clear()
 $files=$sub -eq '传文件'
 $rows=@($cache.list|Where-Object{$_})
 if($files -and $sending){return}
 if(!$rows.Count){
  if($files){Add-Action $people '先连接一位同事' {Show-Page '同事'} $null $true}
  return
 }
 if($files){
  $online=@($rows|Where-Object{$_.canSend})
  if(!$staged){
   Add-Pair $people '可接收的同事' "$($online.Count) 人"
   if($online.Count){Add-Label $people (($online.label) -join '、') 'Muted'}
   return
  }
  if(!$online.Count){
   Add-Label $people '文件已保留。等对方打开胶囊，刷新后再选收件人。' 'Muted'
   Add-Action $people '刷新连接' {send 'list'} $null $true
   return
  }
  Add-Label $people '选择收件人' 'Ink' 15
  Add-Label $people '核对设备编号，确认后发送原件。请先移除敏感内容。' 'Muted' 12
  $grid=Add-Row $people 3
  foreach($r in $online){
   $suffix=$r.id.Substring([Math]::Max(0,$r.id.Length-6))
   $number=if(@($rows|Where-Object{$_.label -eq $r.label}).Count -gt 1){"核对 · $suffix"}else{$suffix}
   Add-Action $grid "$($r.label) · $number" {Send-Staged $this.Tag} $r
   $person=$grid.Children[$grid.Children.Count-1]
   $person.SetResourceReference([Windows.Controls.Button]::BackgroundProperty,'Card')
   $person.HorizontalContentAlignment='Stretch'
   $person.ToolTip="$($r.label) · $($r.id)"
   if($number -like '核对*'){$person.SetResourceReference([Windows.Controls.Button]::ForegroundProperty,'Caution')}
   $person.ContentTemplate=$w.Resources['FileRecipient']
   $person.Content=@{initial=[Globalization.StringInfo]::GetNextTextElement([string]$r.label);name=$r.label;number=$number}
  }
  return
 }
 Add-Label $people "已绑定 · $($rows.Count)" 'Muted' 12
 foreach($r in $rows){
  $suffix=$r.id.Substring([Math]::Max(0,$r.id.Length-6))
  $hint=if($r.canAsk){'查授权笔记  ›'}else{'未开放查询'}
  $parent=Add-Card $people
  Add-Action $parent $r.label {Show-Query $this.Tag} $r $false "$suffix   ·   $hint"
  $person=$parent.Children[$parent.Children.Count-1]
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
  $person.IsEnabled=[bool]$r.canAsk
  $row=Add-Row $parent
  Add-Action $row '查共享笔记' {Show-Query $this.Tag} $r $true
  $row.Children[0].IsEnabled=[bool]$r.canAsk
  Add-Action $row '传文件' {Show-Page '同事' '传文件'}
  $scope=if($r.layers.Count -eq 4){'全部知识库'}elseif($r.layers.Count -or $r.selected){'部分知识库'}else{'未开放'}
  Add-Pair $parent '我共享给对方' $scope
  Add-Pair $parent '对方共享给我' $(if($r.canAsk){'已授权查询'}else{'暂不可查询'}) 'Muted'
  $row=Add-Row $parent 3
  Add-Action $row '共享设置' {Show-Share $this.Tag} $r
  foreach($key in 'outgoing','history'){
   $title=if($key -eq 'outgoing'){'我查对方'}else{'对方查我'}
   Add-Action $row "$title $($r.$key.Count)" { $script:sub='记录';Show-Receipts $this.Tag.id $this.Tag.key } @{id=$r.id;key=$key}
  }
 }
}
function Set-Staged($path){
 if($sending){return}
 $script:staged=$path;$script:transferNote=''
 Set-Open $true
 Show-Page '同事' '传文件'
 send 'list'
}
function Finish-Transfer($code){
 $script:sending=$false
 if($code -ceq 'SAVED'){
  $script:staged='';$script:transferNote='';fileNotice '对方已保存文件'
 }else{
  $script:transferNote=switch($code){
   BUSY {'对方忙，请稍后重试'}
   OFFLINE {'对方离线，请刷新连接'}
   REFUSED {'连接被拒绝，请双方更新并重启胶囊'}
   INVALID {'请选择非空、16 MiB 内的普通文件或安全的 Skill 目录'}
   DECLINED {'对方未接收或邀请已过期'}
   default {'未确认送达，请先让对方检查已收文件'}
  }
  fileNotice $transferNote
 }
 if($sub -eq '传文件'){Show-Page '同事' '传文件'}
}
function Send-Staged($peer){
 if($sending -or !$staged -or !$peer.canSend){return}
 $script:choosing=$true
 try{
  $path=$staged
  $name=[IO.Path]::GetFileName($path)
  if([Windows.MessageBox]::Show($w,"将 $name 原样发送给 $($peer.label) · $($peer.id)？请检查敏感信息。",'确认发送','YesNo','Question','No') -eq 'Yes'){
   if($sending -or $path -cne $staged -or !($cache.list|Where-Object{$_.id -ceq $peer.id -and $_.label -ceq $peer.label -and $_.canSend})){
    fileNotice '文件或收件人已变化，请重新选择';return
   }
   $script:transferNote="正在发送给 $($peer.label)，等待对方保存…"
   $script:sending=$true;send 'send' $path $peer.id;Show-Page '同事' '传文件'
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
 $script:taskBusy=$action
 send 'tasks' (@{action=$action;id=$item.id;revision=$item.revision;title=$title}|ConvertTo-Json -Compress)
}
function Edit-LocalTask($item=$null){
 Reset-Inspector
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
function Open-Nodes($id='default',$title='新任务默认设置',$people=$false){
 $script:openPeople=$people
 if($deskWindow){$side.Visibility='Collapsed'}
 $script:nodeID=$id;$script:nodeTitle=$title;$script:sub='节点'
 $Body.Children.Clear()
 Add-Action $Body '‹  任务看板' {Show-Page '工作台'}
 Add-Label $Body '读取协作节点…'
 send 'nodes' '' $id
}
function Show-NodeSkills($key){
 $script:bindingKey=$key
 $Body.Children.Clear()
 Add-Action $Body '‹  交付插件' {Show-Nodes $true}
 Add-Label $Body "为 $key 选择本机 Skill" 'Ink' 15
 $script:skillSearch=Add-Field $Body '搜索已安装的 Skill' 64
 $skillSearch.Padding=0
 Add-Action $Body '不启用' {$script:nodeDraft.$bindingKey='';Show-Nodes $true} $null (!$nodeDraft.$key)
 $script:skillRows=Add-Card $Body
 $skillSearch.Add_TextChanged({Show-NodeMatches})
 Show-NodeMatches
}
function Show-NodeMatches {
 $skillRows.Children.Clear()
 foreach($name in $nodeDraft.skills){
  if($name -and $name.IndexOf($skillSearch.Text.Trim(),[StringComparison]::OrdinalIgnoreCase) -ge 0){
   Add-Action $skillRows $name {$script:nodeDraft.$bindingKey=$this.Tag;Show-Nodes $true} $name ($nodeDraft.$bindingKey -eq $name)
   $btn=$skillRows.Children[$skillRows.Children.Count-1]
   $label=[Windows.Controls.TextBlock]::new()
   $label.Text=$name;$label.TextWrapping='Wrap'
   $btn.Content=$label
  }
 }
 if(!$skillRows.Children.Count){Add-Label $skillRows '没有匹配的 Skill。请检查本机安装后重新打开。' 'Muted'}
}
function Test-LocalSuggestion {
 return $nodeID -eq 'default' -and !$nodeDraft.assignment -and $nodeDraft.suggested -and $nodeDraft.available.Count -lt 3
}
function Current-Route {
 if(Test-LocalSuggestion){return $nodeDraft.suggested.PSObject.Copy()}
 if($nodeDraft.assignment){return $nodeDraft.assignment}
 $cr=$nodeDraft.review -eq 'claude'
 return [pscustomobject]@{design='agy';develop='codex';review=$(if($cr){'claude'}else{'agy'});verify=$(if($cr){'agy'}else{'claude'})}
}
function Node-Problem {
 if($nodeID -eq 'default'){
  foreach($k in 'jira','gitlab','paas'){
   if($nodeDraft.$k -and $nodeDraft.skills -cnotcontains $nodeDraft.$k){return "请在交付插件中重新选择 $k"}
  }
 }
 if(!$nodeDraft.assignment -or $nodeID -ne 'default'){return}
 $r=$nodeDraft.assignment
 if($r.develop -eq 'agy'){return 'AGY 只支持只读步骤'}
 if($r.review -eq $r.develop -or $r.verify -eq $r.develop){return '请让其他 AI 审查和复核'}
 foreach($k in 'design','develop','review','verify'){if($nodeDraft.available -notcontains $r.$k){return '有 AI 未找到，请重新分配'}}
}
function Save-NodeConfig {
 if(Node-Problem){return}
 send 'saveNodes' ($nodeDraft|Select-Object review,fixes,onFailure,revision,jira,gitlab,paas,assignment|ConvertTo-Json -Compress) $nodeID
}
$aiLabels=[ordered]@{codex='Codex';claude='Claude Code';agy='AGY'}
$roleNames=[ordered]@{design='方案设计';develop='开发与测试';review='代码审查';verify='最终复核'}
$roleIcons=@{
 design='M2,1 H11 L16,6 V19 H2 Z M11,1 V6 H16 M5,10 H13 M5,14 H10'
 develop='M6,3 L1,8 6,13 M13,3 L18,8 13,13 M11,1 L8,15'
 review='M14,7 A6.5,6.5 0 1 1 1,7 A6.5,6.5 0 1 1 14,7 M12,12 L17,17'
 verify='M9,1 L17,4 V9 Q16,15 9,19 Q2,15 1,9 V4 Z M5,9 L8,12 13,7'
}
function Role-Problem($role,$agent,$route){
 if($role -eq 'develop' -and $agent -eq 'agy'){return '仅支持只读'}
 if($nodeDraft.available -notcontains $agent){return '未检测到'}
 if($role -in 'review','verify' -and $agent -eq $route.develop){return '负责开发'}
 return ''
}
function Show-Assignments($card){
 $n=$nodeDraft
 $localSuggestion=Test-LocalSuggestion
 $needsTools=!$n.assignment -and !$n.suggested -and $n.available.Count -lt 2
 $r=Current-Route
 $row=Add-Row $card
 Add-Label $row "已找到 $($n.available.Count) 个命令行工具" 'Ink'
 $row.Children[0].VerticalAlignment='Center'
 Add-Action $row '重新扫描' {send 'scanNodes' '' $nodeID}
 $row.Children[1].HorizontalAlignment='Right'
 if($needsTools){
  Add-Label $card '协作需要两位 AI' 'Ink' 15
  Add-Label $card '安装并登录至少两个命令行工具，再点重新扫描。记忆和个人待办仍可用。' 'Muted'
  foreach($key in $aiLabels.Keys){
   $present=$n.available -contains $key
   Add-Pair $card $aiLabels[$key] $(if($present){'已检测到'}else{'未检测到'}) $(if($present){'Mint'}else{'Muted'})
  }
 }else{
 foreach($role in $roleNames.Keys){
  $current=$r.$role
  $status=Role-Problem $role $current $r
  $label=("$($roleNames[$role]) · $($aiLabels[$current]) $status").Trim()
  $group=[Windows.Controls.StackPanel]::new()
  [void]$card.Children.Add($group)
  Add-Action $group $label {
   $list=$this.Parent.Children[1]
   $open=$list.Visibility -ne 'Visible'
   foreach($line in $this.Parent.Parent.Children){
    if($line -is [Windows.Controls.StackPanel]){$line.Children[1].Visibility='Collapsed'}
   }
   if($open){$list.Visibility='Visible';$list.BringIntoView()}
  } $role
  $choice=$group.Children[0]
  $choice.HorizontalContentAlignment='Stretch';$choice.Padding='4,4'
  $choice.ContentTemplate=$w.Resources['RoleLine']
  $choice.Content=@{title=$roleNames[$role];name=$aiLabels[$current];status=$status;icon=$roleIcons[$role]}
  $choice.ToolTip="选择$($roleNames[$role])的负责人"
  $list=Add-Row $group 3
  $list.Visibility='Collapsed'
  foreach($key in $aiLabels.Keys){
   $reason=Role-Problem $role $key $r
   $mark=if($current -eq $key){'✓  '}else{''}
   Add-Action $list ($mark+$aiLabels[$key]) {
    $route=Current-Route
    $field=$this.Tag.role
    if(Role-Problem $field $this.Tag.agent $route){return}
    $route.$field=$this.Tag.agent
    $script:nodeDraft.assignment=$route
    Show-Nodes -people $true
    $i=[array]::IndexOf(@($roleNames.Keys),$field)
    if($i -ge 0){[void]$Body.Children[2].Child.Children[$i+1].Children[0].Focus()}
   } @{role=$role;agent=$key} ($current -eq $key)
   $item=$list.Children[$list.Children.Count-1];$item.Padding='1,4'
   if($reason){$item.IsEnabled=$false;$item.ToolTip=$reason;[Windows.Controls.ToolTipService]::SetShowOnDisabled($item,$true)}
   [Windows.Automation.AutomationProperties]::SetName($item,("$($roleNames[$role]) · $mark$($aiLabels[$key]) $reason").Trim())
  }
 }
 $row=Add-Row $Body
 if($localSuggestion){Add-Label $row '本机推荐 · 保存后生效' 'Mint'}
 elseif($n.suggested){
  $recommended=$n.assignment -and !@($roleNames.Keys | Where-Object {$r.$_ -ne $n.suggested.$_}).Count
  Add-Action $row $(if($recommended){'✓  已选推荐分工'}else{'使用推荐分工'}) {$script:nodeDraft.assignment=$nodeDraft.suggested.PSObject.Copy();Show-Nodes -people $true} $null $true
 }
 if(!$localSuggestion){Add-Action $row '恢复默认' {$script:nodeDraft.assignment=$null;$script:nodeDraft.review='claude';Show-Nodes -people $true}}
 }
 $issue=Node-Problem
 if($issue){Add-Label $Body $issue 'Caution'}
 elseif($localSuggestion){Add-Label $Body '审查和复核由同一位 AI 分两次完成，开发者不自审。' 'Muted'}
 elseif(!$needsTools){Add-Label $Body '仅检测命令行，需自行登录。新会话可临时指定分工。' 'Muted'}
 Add-Action $Body $(if($localSuggestion){'采用推荐并保存'}elseif($needsTools){'仅保存偏好'}else{'保存设置'}) {
  if($this.Tag){$script:nodeDraft.assignment=$nodeDraft.suggested.PSObject.Copy()}
  $this.IsEnabled=$false;Save-NodeConfig
 } $localSuggestion
 $btn=$Body.Children[$Body.Children.Count-1]
 $btn.Style=$w.Resources['PrimaryAction'];$btn.IsEnabled=!$issue
}
function Show-Nodes($plugins=$false,$people=$false){
 $Body.Children.Clear()
 $n=$nodeDraft
 $saveRow=$Body
 $globalNodes=$nodeID -eq 'default'
 $recommend=!$plugins -and (Test-LocalSuggestion)
 $incomplete=!$plugins -and $globalNodes -and !$n.assignment -and !$n.suggested -and $n.available.Count -lt 2
 $row=Add-Row $Body $(if($globalNodes){3}else{2})
 Add-Action $row '‹  任务看板' {Show-Page '工作台'}
 Add-Label $row '协作节点' 'Ink' 16
 $row.Children[1].TextAlignment='Center'
 if(!$globalNodes){Add-Label $Body $nodeTitle 'Muted'}
 if($globalNodes){
  Add-Label $row $nodeTitle 'Muted'
  $row.Children[2].TextAlignment='Right';$row.Children[2].VerticalAlignment='Center'
  $row=Add-Row $Body 3
  Add-Action $row 'AI 分工' {Show-Nodes -people $true} $null $people
  Add-Action $row '执行路线' {Show-Nodes} $null (!$plugins -and !$people)
  Add-Action $row '交付插件' {Show-Nodes $true} $null $plugins
 }
 $card=Add-Card $Body
 if($people){Show-Assignments $card;return}
 if($plugins){
  foreach($key in 'jira','gitlab','paas'){
   $row=Add-Row $card
   $desc=[Windows.Controls.StackPanel]::new()
   [void]$row.Children.Add($desc)
   Add-Label $desc (@{jira='Jira';gitlab='GitLab';paas='PaaS'}[$key]) 'Ink' 15
   Add-Label $desc (@{jira='方案确认后建单';gitlab='复核后提交与合并';paas='合并后发测'}[$key]) 'Muted' 12
   $missing=$n.$key -and $n.skills -cnotcontains $n.$key
   $bound=if($missing){"本机未找到 · $($n.$key)"}elseif($n.$key){$n.$key}else{'未绑定'}
   Add-Action $row "$bound  ›" {Show-NodeSkills $this.Tag} $key ($n.$key -and !$missing)
   $btn=$row.Children[1];$btn.VerticalAlignment='Center'
   $btn.ToolTip=$bound
   $label=[Windows.Controls.TextBlock]::new()
   $label.Text=$btn.Content;$label.TextTrimming='CharacterEllipsis';$label.MaxWidth=158
   $btn.Content=$label
  }
  Add-Label $Body '插件可选，凭据由各自的 Skill 管理。复制模板不会带上绑定。' 'Muted'
 }else{
  $lane=$w.Resources['TeamRoute'].LoadContent()
  $route=Current-Route
  $names=@{codex='Codex';claude='Claude Code';agy='AGY'}
  $lane.DataContext=@{design=$names[$route.design];develop=$names[$route.develop];review=$names[$route.review];verify=$names[$route.verify]}
  $steps=@('方案设计','开发与测试','独立审查','最终复核')
  if(!$globalNodes){
   $lane.ColumnDefinitions[0].Width=0
   $lane.Children[0].Visibility='Collapsed';$lane.Children[4].Visibility='Collapsed'
   $steps=$steps[1..3]
  }
  [void]$card.Children.Add($lane)
  $row=Add-Row $card $steps.Count
  foreach($label in $steps){Add-Label $row $label 'Muted';$row.Children[$row.Children.Count-1].TextAlignment='Center'}
  $row=Add-Row $card
  Add-Label $row $(if($n.fixes){"未通过交回 $($names[$route.develop])"}else{'未通过时暂停'}) 'Mint'
  $row.Children[0].VerticalAlignment='Center'
  Add-Action $row '⇄   交换审查与复核' {
   if($nodeDraft.assignment){
    $r=$nodeDraft.assignment
    $prior=$r.review;$r.review=$r.verify;$r.verify=$prior
   }else{$script:nodeDraft.review=if($nodeDraft.review -eq 'claude'){'antigravity'}else{'claude'}}
   Show-Nodes
  }
  if($route.review -eq $route.verify){$row.Children[1].IsEnabled=$false;$row.Children[1].Content='同一位 AI 复核'}
  $row=Add-Row $Body
  Add-Label $row '自动返修上限' 'Ink' 15
  $step=Add-Row $row 3
  foreach($delta in -1,0,1){
   if(!$delta){Add-Label $step "$($n.fixes) 次" 'Ink' 15;$step.Children[1].TextAlignment='Center';continue}
   Add-Action $step $(if($delta -lt 0){'−'}else{'＋'}) {
    $script:nodeDraft.fixes+=$this.Tag
    if(!$nodeDraft.fixes){$script:nodeDraft.onFailure='pause'}
    Show-Nodes
   } $delta
   $button=$step.Children[$step.Children.Count-1]
   $button.IsEnabled=($n.fixes+$delta -in 0..3)
   $button.SetResourceReference([Windows.Controls.Button]::BackgroundProperty,'Card')
   [Windows.Automation.AutomationProperties]::SetName($button,$(if($delta -gt 0){'增加次数'}else{'减少次数'}))
  }
  Add-Preference $Body '发测后自动返修' ($n.onFailure -eq 'repair') $null {
   $script:nodeDraft.onFailure=if($this.IsChecked){'repair'}else{'pause'}
  }
  $Body.Children[$Body.Children.Count-1].IsEnabled=($n.fixes -gt 0)
  Add-Label $Body $(if(!$n.fixes){'返修已关闭。提高次数上限后，才能开启发测后返修。'}else{'审查与发测共用次数，环境异常会暂停。返修会修改本地代码并消耗额度，提交和发测需分别确认。'}) 'Muted' 12
  if($recommend){Add-Label $Body '按本机可用的 AI 推荐，保存后生效。' 'Muted'}
  if($incomplete){Add-Label $Body '预设分工 · 还需配置 AI' 'Caution'}
  if(!$n.assignment -and !$recommend){
  $saveRow=Add-Row $Body 3
  Add-Action $saveRow '复制模板' {
   try{[Windows.Clipboard]::SetText(($nodeDraft|Select-Object review,fixes,onFailure|ConvertTo-Json -Compress));fileNotice '已复制执行路线'}catch{fileNotice '无法访问剪贴板'}
  }
  Add-Action $saveRow '粘贴模板' {
   try{
    $raw=[Windows.Clipboard]::GetText()
    if($raw.Length -gt 1024){throw 'invalid'}
    $cfg=$raw|ConvertFrom-Json
    if($cfg.review -cnotin 'claude','antigravity' -or ($cfg.fixes -isnot [long] -and $cfg.fixes -isnot [int]) -or $cfg.fixes -notin 0..3 -or $cfg.onFailure -cnotin 'repair','pause' -or (!$cfg.fixes -and $cfg.onFailure -eq 'repair')){throw 'invalid'}
    foreach($key in 'review','fixes','onFailure'){$script:nodeDraft.$key=$cfg.$key}
    Show-Nodes
   }catch{fileNotice '无法识别此节点模板'}
  }
  }
 }
 if(Node-Problem){Add-Label $Body "AI 分工 · $(Node-Problem)" 'Ink'}
 Add-Action $saveRow $(if($recommend){'采用推荐并保存'}elseif($incomplete){'仅保存偏好'}elseif($globalNodes){'保存设置'}else{'应用到此任务'}) {
  if($this.Tag){$script:nodeDraft.assignment=$nodeDraft.suggested.PSObject.Copy()}
  $this.IsEnabled=$false
  Save-NodeConfig
 } $recommend
 $saveRow.Children[$saveRow.Children.Count-1].Style=$w.Resources['PrimaryAction']
 $saveRow.Children[$saveRow.Children.Count-1].IsEnabled=!(Node-Problem)
}
function Show-Inbox($query='') {
 $Body.Children.Clear()
 if(!$deskWindow){
  $row=Add-Row $Body 3
  Add-Action $row '任务看板' {Show-Inbox} $null $true
  Add-Action $row '会话与协作' {Show-Sessions}
  Add-Action $row '打开大工作台' {Open-Workbench}
  $row.Children[2].SetResourceReference([Windows.Controls.Button]::ForegroundProperty,'Mint')
 }else{Reset-Inspector}
 $row=[Windows.Controls.DockPanel]::new()
 $row.Margin='0,4'
 [void]$Body.Children.Add($row)
 Add-Action $row '＋  新建待办' {Edit-LocalTask}
 $row.Children[0].Style=$w.Resources['PrimaryAction']
 Add-Action $row '协作节点' {Open-Nodes -people $true}
 foreach($btn in $row.Children){[Windows.Controls.DockPanel]::SetDock($btn,'Right')}
 if($deskWindow){Add-Label $row '任务看板' 'Ink' 15}
 else{$script:taskSearch=Add-Field $row '搜索任务或项目'}
 $script:filterRow=Add-Row $Body 3
 foreach($key in '当前','已完成','回收站'){
  Add-Action $filterRow $key {$script:taskFilter=$this.Tag;Show-Inbox $taskSearch.Text} $key ($key -eq $taskFilter)
 }
 if($deskWindow){$script:taskSearch=Add-Field $Body '搜索任务或项目'}
 $taskSearch.Text=$query
 $taskSearch.Padding=0
 $script:matchesPanel=[Windows.Controls.StackPanel]::new()
 [void]$Body.Children.Add($matchesPanel)
 $taskSearch.Add_TextChanged({Show-Matches})
 Show-Matches
}
function Show-Matches {
 $matchesPanel.Children.Clear()
 if(!$cache.tasks){Add-Label $matchesPanel '正在读取本机任务…';return}
 if($cache.tasks.skipped){Add-Label $matchesPanel '部分流程未能读取，请刷新核对。' 'Muted'}
 $term=$taskSearch.Text.Trim()
 $groups=@{'当前'=[Collections.ArrayList]::new();'已完成'=[Collections.ArrayList]::new();'回收站'=[Collections.ArrayList]::new()}
 foreach($t in $cache.tasks.items){
  if(("$($t.title) $($t.label) $($t.detail)").IndexOf($term,[StringComparison]::OrdinalIgnoreCase) -lt 0){continue}
  $key=if($t.trashed){'回收站'}elseif($t.state -eq 'done'){'已完成'}else{'当前'}
  [void]$groups[$key].Add($t)
 }
 foreach($btn in $filterRow.Children){$btn.Content="$($btn.Tag)  $($groups[$btn.Tag].Count)"}
 $rows=$groups[$taskFilter]
 if($traceID -and $rows.id -notcontains $traceID){Reset-Inspector}
 if(!$rows.Count){Add-Label $matchesPanel $(if($term){'没有匹配的任务'}elseif($taskFilter -eq '当前'){'新建第一条待办，无需项目或账号。'}else{'这里还没有任务。'}) 'Muted'}
 $last=''
 foreach($t in $rows){
  if($taskFilter -eq '当前' -and $last -ne $t.state){
   $last=$t.state
   $caption=@{'attention'='需要你处理';'active'='进行中';'todo'='待办'}[$last]
   Add-Label $matchesPanel $caption $(if($last -eq 'attention'){'Caution'}else{'Muted'})
  }
  $card=Add-Card $matchesPanel
  if($t.trashed){
   Add-Label $card $t.title
   Add-Action $card '恢复' {Invoke-LocalTask 'restore' $this.Tag} $t $true
  }elseif($t.source -eq 'local'){
   $exp=[Windows.Controls.Expander]::new()
   $exp.SetResourceReference([Windows.Controls.Control]::ForegroundProperty,'Ink')
   $exp.Header=[Windows.Controls.TextBlock]::new()
   $exp.Header.Text=$t.title;$exp.Header.FontWeight='SemiBold';$exp.Header.TextWrapping='Wrap'
   [Windows.Automation.AutomationProperties]::SetName($exp,$t.title)
   [void]$card.Children.Add($exp)
   $actionRow=[Windows.Controls.Primitives.UniformGrid]::new()
   $actionRow.Columns=4;$exp.Content=$actionRow
   if($t.state -eq 'todo'){Add-Action $actionRow '进行中' {Invoke-LocalTask 'active' $this.Tag} $t}
   if($t.state -ne 'todo'){Add-Action $actionRow '移回待办' {Invoke-LocalTask 'todo' $this.Tag} $t}
   if($t.state -ne 'done'){Add-Action $actionRow '完成' {Invoke-LocalTask 'done' $this.Tag} $t $true}
   Add-Action $actionRow '改名' {Edit-LocalTask $this.Tag} $t
   Add-Action $actionRow '移除' {Invoke-LocalTask 'trash' $this.Tag} $t
  }else{
   $line=[Windows.Controls.DockPanel]::new()
   [void]$card.Children.Add($line)
   if($t.source -eq 'team' -and $t.state -ne 'done'){
    Add-Action $line '调整节点' {Open-Nodes $this.Tag.id $this.Tag.title} $t $true
    [Windows.Controls.DockPanel]::SetDock($line.Children[0],'Right')
    $line.Children[0].VerticalAlignment='Center'
   }
   Add-Action $line $t.title {
    $script:traceID=$this.Tag
    if($deskWindow){$inspector.Children.Clear();Add-Label $inspector '读取时间线…';Show-Matches}
    send 'tasktrace' '' $traceID
   } $t.id $false "$($t.label) · $($t.detail)"
   $main=$line.Children[$line.Children.Count-1]
   $main.Content.Children[0].FontWeight='SemiBold'
   if($t.state -eq 'attention'){$main.Content.Children[1].SetResourceReference([Windows.Controls.TextBlock]::ForegroundProperty,'Caution')}
   if($deskWindow -and $traceID -eq $t.id){
    $card.Parent.SetResourceReference([Windows.Controls.Border]::BackgroundProperty,'Wash')
    $main.SetResourceReference([Windows.Controls.Button]::BackgroundProperty,'Wash')
   }
   if($t.state -eq 'done'){Add-Action $card '移到回收站' {Invoke-LocalTask 'trash' $this.Tag} $t}
  }
 }
}
$sessionQuery=''
$selectedSession=''
function Show-SessionRows {
 $sessionRows.Children.Clear()
 $terms=$sessionQuery.Trim() -split '\s+'
 $counts=@{}
 foreach($row in $cache.desk.sessions){if($row.session){$counts[$row.session]++}}
 $names=@{codex='Codex';claude='Claude Code';antigravity='Antigravity';team='共享任务'}
 $items=@($cache.desk.sessions|Where-Object{
  if(!$_){return $false}
  $text="$($_.session) $($_.client) $($names[$_.client]) $($_.summary)"
  foreach($word in $terms){if($text.IndexOf($word,[StringComparison]::OrdinalIgnoreCase) -lt 0){return $false}}
  return $true
 })
 if(!$items.Count){
  Add-Label $sessionRows $(if($sessionQuery){'没有匹配的会话'}else{'近 7 天没有可读取的会话'}) 'Muted'
  if($sessionQuery){Add-Action $sessionRows '清空搜索' {$sessionSearch.Clear();[void]$sessionSearch.Focus()}}
  if($deskWindow){Reset-Inspector}
  return
 }
 $current=$items|Where-Object{($_.sessionKey -and $_.sessionKey -eq $selectedSession) -or ($_.taskID -and $_.taskID -eq $selectedSession)}|Select-Object -First 1
 if(!$current){$current=$items[0]}
 Add-Label $sessionRows "近 7 天 · $($items.Count) 条" 'Muted' 12
 foreach($item in $items){
  $note=$names[$item.client]
  if(!$note){$note=$item.client}
  if($item.time){$note+='  ·  '+[DateTimeOffset]::FromUnixTimeMilliseconds([long]$item.time).LocalDateTime.ToString('MM/dd HH:mm')}
  if($item.errors){$note+="  ·  $($item.errors) 次失败"}
  if($item.handoffs){$note+="  ·  $($item.handoffs) 次交接"}
  Add-Action $sessionRows $item.session {
   $script:selectedSession=if($this.Tag.taskID){$this.Tag.taskID}else{$this.Tag.sessionKey}
   if($deskWindow){Show-SessionRows}else{Show-Trace $this.Tag $false}
  } $item ($deskWindow -and $item -eq $current) $note
  $button=$sessionRows.Children[$sessionRows.Children.Count-1]
  $button.Content.Children[0].FontWeight='SemiBold'
  if($counts[$item.session] -gt 1 -and $item.summary -and $item.summary -ne $item.session){
   Add-Label $button.Content $item.summary 'Muted' 12
   $intro=$button.Content.Children[2]
   $intro.TextWrapping='NoWrap';$intro.TextTrimming='CharacterEllipsis'
  }
  $button.ToolTip=$item.summary
 }
 if($deskWindow){Show-Trace $current $false}
}
function Show-Desk {
 if($sub -eq '任务'){Show-Inbox;return}
 $Body.Children.Clear()
 if(!$deskWindow){Add-Action $Body '‹  任务看板' {$script:sub='任务';Show-Inbox;Invoke-LocalTask}}else{Reset-Inspector}
 $d=$cache.desk
 if(!$d){Add-Label $Body '正在读取工作台…';return}
 $row=Add-Row $Body
 Add-Label $row '本机会话与协作' 'Ink' 15
 $toggle=[Windows.Controls.CheckBox]::new()
 $toggle.Content='启用';$toggle.IsChecked=$d.enabled
 $toggle.Add_Click({$this.IsEnabled=$false;send 'desk' $(if($this.IsChecked){'on'}else{'off'})})
 [void]$row.Children.Add($toggle)
 if(!$d.enabled){
  $script:sessionQuery='';$script:selectedSession='';$script:sessionRows=$null;$script:sessionSearch=$null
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
   if(!$d.messages.Count){Add-Label $Body '还没有会话交接记录。' 'Muted'}
   Add-Label $Body '在两个已接入 MCP 的会话里分别说「登记当前会话」，再告诉 AI 要把什么交给谁。' 'Muted'
   $Body.Children[$Body.Children.Count-1].ToolTip='登记使用 agent_sessions，接收使用 agent_inbox。'
   foreach($m in $d.messages){
    $box=Add-Card $Body
    Add-Label $box "$($m.from) → $($m.to)  ·  $($m.state)" 'Mint'
    Add-Label $box $m.text
   }
  }
  default {
   $script:sessionSearch=Add-Field $Body '搜索会话、AI 或摘要'
   $sessionSearch.Height=34
   $sessionSearch.Text=$sessionQuery
   $script:sessionRows=[Windows.Controls.StackPanel]::new()
   [void]$Body.Children.Add($sessionRows)
   $sessionSearch.Add_TextChanged({$script:sessionQuery=$this.Text;Show-SessionRows})
   Show-SessionRows
  }
 }
}
function Show-Trace($session,$verbose,$limit=20){
 if($deskWindow){$Body=$inspector;$Scroller=$sideScroll}
 $Body.Children.Clear();$Scroller.ScrollToTop()
 if($deskWindow){
  $header=[Windows.Controls.DockPanel]::new()
  [void]$Body.Children.Add($header)
  Add-Action $header '×' {
   Reset-Inspector
   if($sub -eq '任务'){Show-Matches}
   elseif($sessionRows){
    $script:selectedSession=''
    foreach($btn in $sessionRows.Children){if($btn -is [Windows.Controls.Button]){$btn.SetResourceReference([Windows.Controls.Button]::BackgroundProperty,'Card')}}
   }
  }
  [Windows.Controls.DockPanel]::SetDock($header.Children[0],'Right')
  [Windows.Automation.AutomationProperties]::SetName($header.Children[0],'关闭时间线')
  Add-Label $header $(if($session.taskID){'任务时间线'}else{'会话时间线'}) 'Ink' 15
 }else{Add-Action $Body $(if($sub -eq '任务'){'‹  任务看板'}else{'‹  会话列表'}) {$script:traceID='';Show-Desk}}
 Add-Label $Body $session.session 'Ink' 15
 if($session.taskID -and $session.summary){Add-Label $Body $session.summary $(if($session.errors){'Caution'}else{'Muted'})}
 $rows=@($session.items|Where-Object{$_ -and ($_.kind -eq 'chat' -or $_.handoff -or $_.parallel -or $_.branch -or $_.status -in 'error','running')})
 $hidden=$session.items.Count-$rows.Count
 if(!$session.items.Count){Add-Label $Body '还没有执行记录' 'Muted';return}
 if(!$rows.Count){
  $rows=@($session.items)
  Add-Label $Body '执行明细' 'Muted'
 }elseif($hidden){
  Add-Action $Body $(if($verbose){'收起执行明细'}else{"展开 $hidden 条明细"}) {
   Show-Trace $this.Tag.record (!$this.Tag.details)
  } @{record=$session;details=$verbose} $true
  if($verbose){$rows=@($session.items)}
 }else{Add-Label $Body '关键进展' 'Muted'}
 $at=0
 foreach($item in ($rows|Select-Object -First $limit)){
  $at++
  $date=[DateTimeOffset]::FromUnixTimeMilliseconds([long]$item.time).LocalDateTime
  $stamp=if($date.Date -eq [DateTime]::Today){$date.ToString('HH:mm')}else{$date.ToString('MM/dd HH:mm')}
  $agent=if($item.actor){$item.actor}else{$item.handoff}
  $badge=switch($agent){'codex'{'CX'} 'claude'{'CC'} 'agy'{'AG'} 'antigravity'{'AG'} default{[string]$at}}
  $title=$item.title
  if($item.actor){
   $key=if($item.actor -eq 'antigravity'){'agy'}else{$item.actor}
   $actor=$aiLabels[$key]
   if($actor -and $title -cnotlike "*$actor*"){
    $title=$title -replace (' · '+[regex]::Escape($key)+'(?= · |$)'),''
    $title+=" · $actor"
   }
  }
  $step=$w.Resources['TimelineStep'].LoadContent()
  $step.DataContext=@{title=$title;time=$stamp;stamp=$date.ToString('yyyy-MM-dd HH:mm:ss');badge=$badge}
  if($at -eq $rows.Count){$step.Children[0].Visibility='Collapsed'}
  [void]$Body.Children.Add($step)
  $box=$step.Children[2]
  if($item.status -eq 'error'){
   $step.Children[1].SetResourceReference([Windows.Controls.Border]::BorderBrushProperty,'Caution')
   $step.Children[1].BorderThickness=1
   Add-Label $box '执行失败' 'Caution'
  }elseif($item.status -eq 'running'){Add-Label $box '执行中' 'Mint'}
  if($item.detail){
   $long=$item.detail.Length -gt 40 -or $item.detail -match '[\r\n]'
   $summary=if($long){($item.detail -split '[\r\n]')[0] -replace '^(.{40}).+$','$1…'}else{$item.detail}
   Add-Label $box $summary 'Muted'
   $box.Children[$box.Children.Count-1].Margin='0,5,0,0'
   if($long){Add-Disclosure $box '展开全文' $item.detail}
  }
  if($item.parallel){
   $group=$item.parallel
   Add-Label $box ("{0} 路并行 · 重叠 {1:N2} 秒" -f $group.peak,($group.overlap/1000)) 'Mint'
   $spans=@($group.spans|Select-Object -First 6)
   $start=($spans|ForEach-Object{$_.start}|Measure-Object -Minimum).Minimum
   $end=($spans|ForEach-Object{$_.end}|Measure-Object -Maximum).Maximum
   foreach($span in $spans){
    $line=[Windows.Controls.DockPanel]::new()
    [void]$box.Children.Add($line)
    $label=if($span.agent -eq 'antigravity'){'AGY'}elseif($aiLabels[$span.agent]){$aiLabels[$span.agent]}else{$span.agent}
    Add-Label $line $label 'Ink' 12
    $line.Children[0].Width=76
    Add-Label $line ("{0:N2} 秒" -f (($span.end-$span.start)/1000)) 'Muted' 12
    [Windows.Controls.DockPanel]::SetDock($line.Children[1],'Right')
    $track=[Windows.Controls.Grid]::new()
    $track.Height=5
    foreach($size in @(($span.start-$start),($span.end-$span.start),($end-$span.end))){
     $column=[Windows.Controls.ColumnDefinition]::new()
     $column.Width=[Windows.GridLength]::new([math]::Max([double]0,[double]$size),[Windows.GridUnitType]::Star)
     [void]$track.ColumnDefinitions.Add($column)
    }
    $bar=[Windows.Controls.Border]::new();$bar.CornerRadius=3
    $bar.SetResourceReference([Windows.Controls.Border]::BackgroundProperty,'Mint')
    [Windows.Controls.Grid]::SetColumn($bar,1)
    [void]$track.Children.Add($bar);[void]$line.Children.Add($track)
   }
   if($group.spans.Count -gt 6){Add-Label $box '其余调用见时间线' 'Muted'}
  }
  if($item.branch){
   $lines=foreach($child in $item.branch){"$($child.client) · $($child.title)  $($child.detail)"}
   Add-Disclosure $box "子会话 · $($item.branch.Count) 条记录" ($lines -join [Environment]::NewLine)
  }
 }
 if($rows.Count -gt $limit){Add-Action $Body "查看更多 · 还剩 $($rows.Count-$limit) 条" {Show-Trace $this.Tag.record $this.Tag.details $this.Tag.limit} @{record=$session;details=$verbose;limit=($limit+20)}}
}
function Show-Receipts($id='',$key=''){
 $script:receiptPeer=$id;$script:receiptDirection=$key
 $Body.Children.Clear()
 Add-Action $Body '‹  返回同事' {Show-Page '同事'}
 $Body.Children[0].HorizontalAlignment='Left'
 $matchesPeer=@($cache.list|Where-Object{$_ -and (!$id -or $_.id -eq $id)})
 if(!$matchesPeer.Count){Add-Label $Body '暂无可查看的同事记录' 'Muted';return}
 foreach($peer in $matchesPeer){
  Add-Label $Body $peer.label 'Ink' 15
  foreach($direction in 'outgoing','history'){
   if($key -and $key -ne $direction){continue}
   $label=if($direction -eq 'outgoing'){'我查对方'}else{'对方查我'}
   $entries=@($peer.$direction | Where-Object{$_})
   Add-Label $Body "$label · $($entries.Count) 条" 'Muted'
   if(!$entries.Count){continue}
   $box=Add-Card $Body
   foreach($item in $entries){
    $stamp=[DateTimeOffset]::FromUnixTimeMilliseconds([long]$item.at).LocalDateTime.ToString('MM-dd HH:mm')
    $outcome=switch($item.outcome){hit {'有结果'} miss {'无结果'} catalog {'查看目录'} default {[string]$item.outcome}}
    $method=switch([string]$item.engine){basic {'关键词'} auto {'自动检索'} catalog {'目录'} default {if($item.engine -and $engineNames[$item.engine]){$engineNames[$item.engine]}else{[string]$item.engine}}}
    Add-Pair $box $item.query $outcome $(if($outcome -in '未完成','请稍后重试'){'Caution'}else{'Mint'})
    Add-Label $box (@($stamp,$method|Where-Object{$_}) -join '   ·   ') 'Muted' 12
   }
  }
 }
}

function Set-ReadingWidth {
 if($deskWindow){$side.Width=if($page -eq '记忆' -and $sub -eq '我的笔记'){[Math]::Max(336.0,$deskWindow.ActualWidth-438)}else{336}}
}
function Reset-Inspector {
 $script:traceID=''
 if(!$deskWindow){return}
 $inspector.Children.Clear()
 Set-ReadingWidth
 $hasSide=$page -eq '工作台' -or ($page -eq '记忆' -and $sub -eq '我的笔记')
 $side.Visibility=if($hasSide){'Visible'}else{'Collapsed'}
 if(!$hasSide){return}
 if($page -eq '记忆'){Add-Label $inspector '选择笔记查看正文' 'Muted';return}
 if($sub -and $sub -ne '任务'){
  Add-Label $inspector '会话时间线' 'Ink' 15
  Add-Label $inspector '选择左侧会话，查看 AI 分工和执行记录。' 'Muted'
  return
 }
 Add-Label $inspector '记忆与工具' 'Ink' 15
 Add-Action $inspector "记忆审核  ·  $([int]$cache.reviewCount) 条待审" {Show-Page '记忆' '审核'} $null $true
 Add-Action $inspector '配置协作节点与交付插件' {Open-Nodes -people $true}
 Add-Label $inspector '最近会话' 'Ink' 15
 foreach($item in ($cache.desk.sessions|Where-Object{$_ -and !$_.taskID}|Select-Object -First 5)){
  Add-Action $inspector $item.session {Show-Trace $this.Tag $false} $item $false $item.client
 }
 Add-Action $inspector '查看本机会话   ›' {Show-Sessions}
}
function Set-Rail {
 $rail.Children.Clear()
 $routes=@(
  @{title='任务';icon='E8FD';key='工作台';mode='任务'},
  @{title='会话';icon='E8F2';key='工作台';mode='时间线'},
  @{title='知识库';icon='E8F1';key='记忆';mode='我的笔记'},
  @{title='记忆建议';icon='E823';key='记忆';mode='审核'},
  @{title='使用记录';icon='E9D9';key='使用记录';mode=''}
 )
 foreach($entry in $routes){
  $picked=switch($entry.title){
   '任务' {$page -eq '工作台' -and $sub -in '任务','节点',''}
   '会话' {$page -eq '工作台' -and $sub -notin '任务','节点',''}
   '知识库' {$page -eq '记忆' -and $sub -ne '审核'}
   '记忆建议' {$page -eq '记忆' -and $sub -eq '审核'}
   default {$page -eq $entry.key}
  }
  Add-Action $rail $entry.title {Show-Page $this.Tag.key $this.Tag.mode} $entry $picked
  $button=$rail.Children[$rail.Children.Count-1]
  $button.Padding='2,9'
  $stack=[Windows.Controls.StackPanel]::new()
  $logo=[Windows.Controls.TextBlock]::new()
  $logo.FontFamily='Segoe MDL2 Assets';$logo.FontSize=17
  $logo.Text=[char][Convert]::ToInt32($entry.icon,16);$logo.HorizontalAlignment='Center';$logo.Margin='0,0,0,5'
  [void]$stack.Children.Add($logo)
  $caption=[Windows.Controls.TextBlock]::new()
  $caption.FontSize=12;$caption.Text=$entry.title;$caption.HorizontalAlignment='Center'
  [void]$stack.Children.Add($caption)
  $button.Content=$stack
 }
}
function Open-Workbench {
 if($deskWindow){
  if($deskWindow.WindowState -eq 'Minimized'){$deskWindow.WindowState='Normal'}
  [void]$deskWindow.Activate();return
 }
 [xml]$shell=@'
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" Title="Mempool · 工作台" Width="1100" Height="700" MinWidth="850" MinHeight="560" WindowStartupLocation="CenterScreen" UseLayoutRounding="True" FontFamily="Segoe UI, Microsoft YaHei UI" FontSize="13" Foreground="{DynamicResource Ink}" Background="{DynamicResource Base}">
 <DockPanel Background="{DynamicResource Base}">
  <DockPanel DockPanel.Dock="Left" Width="82" Background="{DynamicResource Card}" Margin="0,0,10,0">
   <Button Name="Manage" DockPanel.Dock="Bottom" Content="设置" Margin="6,12"/>
   <StackPanel Name="Rail" Margin="4,12"/>
  </DockPanel>
  <Border DockPanel.Dock="Right" Width="336" Name="Side" Background="{DynamicResource Card}" Padding="14">
   <ScrollViewer Name="SideScroll" VerticalScrollBarVisibility="Auto"><StackPanel Name="Inspector"/></ScrollViewer>
  </Border>
  <Border Name="HostPanel" Padding="4,12"/>
 </DockPanel>
</Window>
'@
 $script:deskWindow=[Windows.Markup.XamlReader]::Load([Xml.XmlNodeReader]::new($shell))
 $deskWindow.Resources.MergedDictionaries.Add($w.Resources)
 foreach($key in 'Rail Side SideScroll Inspector HostPanel'.Split(' ')){Set-Variable -Scope Script -Name $key -Value $deskWindow.FindName($key)}
 $deskWindow.FindName('Manage').Add_Click({Show-Page '概览' '管理显示'})
 # Move the live panel, keeping one bridge, one polling loop and one set of actions.
 $Panel.BeginAnimation([Windows.UIElement]::OpacityProperty,$null)
 $Panel.BeginAnimation([Windows.FrameworkElement]::HeightProperty,$null)
 $script:compactHost=$Panel.Parent
 $script:priorHeight=$Panel.Height
 $script:previousPage=$page
 $compactHost.Children.Remove($Panel)
 $hostPanel.Child=$Panel;$Panel.Height=[double]::NaN;$Panel.Visibility='Visible'
 $Nav.Parent.Visibility='Collapsed';$Pin.Visibility='Collapsed'
 $w.Left=$w.Left+$w.Width-292;$w.Width=292;$Fold.Content='⌄'
 $deskWindow.Add_SizeChanged({Set-ReadingWidth})
 $deskWindow.Add_Closed({
  $hostPanel.Child=$null;$Panel.Height=$priorHeight
  $Panel.Visibility='Collapsed';$Nav.Parent.Visibility='Visible';$Pin.Visibility='Visible'
  [void]$compactHost.Children.Add($Panel)
  $script:deskWindow=$null
  foreach($key in 'Rail Side SideScroll Inspector HostPanel'.Split(' ')){Remove-Variable -Scope Script -Name $key}
  Show-Page $previousPage
  if($holding){Set-Open $true}
 })
 Show-Page '工作台' '任务'
 if(!$cache.desk){send 'desk' 'scan'}
 $deskWindow.Show()
}
function Show-Page($name,$mode=''){
 if(($name -ne $page -or $mode -ne $sub) -and !$Receipt.Tag){Clear-Receipt}
 if($codeBox){$codeBox.Clear();$script:codeBox=$null}
 if($name -ne '工作台' -or $mode -ne '时间线'){$script:sessionQuery='';$script:selectedSession='';$script:sessionRows=$null;$script:sessionSearch=$null}
 if($name -eq '记忆' -and !$mode){$mode='我的笔记'}
 $script:page=$name;$script:sub=$mode;$script:section='';$script:noteID='';$script:peerID='';$script:editingLink=$false
 if($deskWindow){Set-Rail}
 Reset-Inspector
 $Nav.Children.Clear();$Body.Children.Clear();$Scroller.ScrollToTop()
 $isReview=$name -eq '记忆' -and $mode -eq '审核'
 $Review.Visibility=if($isReview){'Visible'}else{'Collapsed'}
 $Scroller.Visibility=if($isReview){'Collapsed'}else{'Visible'}
 if($Panel.Visibility -eq 'Visible'){Set-Open $true}
 foreach($tab in '概览','链接','记忆','同事','工作台'){Add-Action $Nav $tab {Show-Page $this.Tag} $tab ($page -eq $tab)}
 if($isReview){
  $ReviewFilter.Clear();$Topics.Children.Clear();$Reading.Children.Clear();$Decisions.Visibility='Collapsed'
  $ReviewTitle.Text='读取建议中…';send 'reviews';return
 }
 switch($name){
  使用记录 {
   $script:historyFilter='total';$script:historyLimit=8;$script:historyOpen=''
   Add-Label $Body '正在读取本机检索记录…' 'Muted'
   send 'history'
  }
  概览 {if($mode){Show-Settings}else{Show-Meter}}
  同事 {Show-People}
  工作台 {if($mode -eq '时间线'){Show-Desk;send 'desk' 'scan'}else{$script:sub='任务';Show-Inbox;Invoke-LocalTask}}
  default {Show-Library}
 }
}
function render($msg){
 if($null -ne $msg.request -and $msg.request -ne $readRequest){return}
 $v=$msg.data
 switch($msg.kind){
  reviewCount {$cache.reviewCount=[int]$v;Show-Meter}
  {$_ -in 'reviews','decide'} {
   if($msg.kind -eq 'decide'){$script:deciding=$false;fileNotice '审核结果已保存'}
   $cache.reviews=@($v|Where-Object{$_});$cache.reviewCount=$cache.reviews.Count
   if($sub -eq '审核'){Show-Topics}elseif($sub -eq '我的笔记'){Show-Page '记忆'}else{Show-Meter}
  }
  nodes {if($page -eq '工作台' -and $sub -eq '节点' -and $v.target -eq $nodeID){
    $script:nodeDraft=$v
    if(!$v.PSObject.Properties['assignment']){$nodeDraft|Add-Member -NotePropertyName assignment -NotePropertyValue $null}
    Show-Nodes -people $openPeople
   }}
  scanNodes {if($page -eq '工作台' -and $sub -eq '节点' -and $v.target -eq $nodeID){
   $nodeDraft.available=$v.available
   $nodeDraft.skills=$v.skills
   $nodeDraft|Add-Member -NotePropertyName suggested -NotePropertyValue $v.suggested -Force
   Show-Nodes -people $true
  }}
  saveNodes {fileNotice '协作节点已保存';if($page -eq '工作台' -and $sub -eq '节点' -and $v.target -eq $nodeID){Show-Page '工作台'}}
  tasks {
   $refresh=$taskBusy -eq 'list';$script:taskBusy=$false;$cache.tasks=$v
   if($page -eq '工作台' -and $sub -eq '任务'){
    if(!$refresh){Show-Inbox}
    elseif($Body.Children.Contains($matchesPanel)){Show-Matches}
   }
  }
  tasktrace {if($page -eq '工作台' -and $sub -eq '任务' -and $traceID -and $traceID -eq $v.taskID){Show-Trace $v $false}}
  desk {$cache.desk=$v;if($deskWindow -and $page -eq '工作台' -and $sub -eq '任务' -and !$traceID){Reset-Inspector};if($page -eq '工作台' -and $sub -notin '任务','节点'){Show-Desk}}
  history {
   if($historyPending -and $v.saved -eq $historyPending){
    if($historyDrafts[$historyPending] -ceq $historySubmitted){$historyDrafts.Remove($historyPending)}
    $script:historyPending='';fileNotice '已保存标注'
   }
   if($page -eq '使用记录'){$cache.history=$v;Show-History $v}
  }
  {$_ -in 'quota','meter'} {$cache[$msg.kind]=$v;Show-Meter}
  {$_ -in 'links','notes','scan','suggest'} {
   $cache[$msg.kind]=$v
   if($page -in '链接','记忆' -and $sub -notin '写笔记','审核' -and $sourceKey -eq $msg.kind -and !$editingLink){
    if($noteID -and $msg.kind -eq 'notes' -and $v.id -notcontains $noteID){
     $script:noteID='';Reset-Inspector
    }
    if(!$noteID -or $deskWindow){Show-Results}
   }
  }
  detail {if($noteID -and $v.id -eq $noteID){Show-Note $v}}
  save {$script:draft='';fileNotice '已保存到个人知识库';if($sub -eq '写笔记'){Show-Page '记忆'}}
  archive {fileNotice '已归档到本机'}
  add {fileNotice '已收录链接';if($page -eq '链接'){Show-Page '链接'}}
  sharing {$script:sharing=$false;fileNotice '已更新共享设置'}
  list {$cache.list=$v;if($sub -eq '权限'){
   $r=$v|Where-Object{$_.id -eq $peerID}
   if($r){Show-Share $r}else{Show-Page '同事'}
  }elseif($sub -eq '记录'){Show-Receipts $receiptPeer $receiptDirection}elseif($page -eq '同事' -and $sub -ne '查询'){Show-Roster}}
  verify {$Status.Text="请双方核对 $v"}
  connect {
   $script:connecting=$false
   fileNotice '连接成功'
   if($page -eq '同事' -and $sub -eq '联系人'){$codeBox.IsEnabled=$true;$invite.IsExpanded=$false}
  }
  engines {if($peerID -eq $v.id){$engine.ItemsSource=@('basic')+@($v.names|Where-Object {$_ -and $_ -ne 'basic'});$engine.SelectedIndex=0}}
  received {
   if($v -is [bool]){fileNotice '已收到文件 · 打开下载目录' $true}
   else{fileNotice "$($v.sender) 发来文件`n$($v.file)" $v.folder}
  }
  send {Finish-Transfer $v}
  ask {send 'list';$script:askBusy=$false;if($peerID -eq $v.id){$answer.Text=$v.answer}}
  update {$cache.checking=$false;$cache.updateError=$false;$cache.latest=$v;Show-Update}
  error {
   switch($v){
    historyLabel {$script:historyPending='';fileNotice '未确认保存，标注内容已保留'}
    history {
     if($page -eq '使用记录'){
      $Body.Children.Clear()
      Add-Label $Body '未能读取本机检索记录' 'Caution'
      Add-Action $Body '重试' {send 'history'}
     }
    }
    detail {
     if($noteID){
      $script:noteID=''
      Reset-Inspector;Show-Results
      fileNotice '笔记可能已变化，正在刷新列表'
      send 'notes'
     }
    }
    sharing {$script:sharing=$false;fileNotice '未确认权限变更，请检查连接后重试';send 'list'}
    decide {$script:deciding=$false;fileNotice '未确认写入，请重新核对建议与来源';send 'reviews'}
    reviews {$ReviewTitle.Text='读取失败，请刷新';$Decisions.Visibility='Collapsed';$DecisionEffect.Text=''}
    tasks {$script:taskBusy=$false;fileNotice '未确认操作结果，请刷新任务后再试'}
    {$_ -in 'nodes','saveNodes'} {fileNotice '请核对任务阶段、自定义分工与本机插件后重试';if($sub -eq '节点'){Show-Page '工作台'}}
    tasktrace {if($traceID -and $page -eq '工作台' -and $sub -eq '任务'){if($deskWindow){Reset-Inspector};fileNotice '任务无法读取，请刷新看板'}}
    desk {if($page -eq '工作台' -and $sub -notin '任务','节点'){$Body.Children.Clear();Add-Action $Body '未能读取工作台 · 重试' {send 'desk' 'scan'}}}
    receive {fileNotice '文件接收未完成'}
    send {Finish-Transfer 'UNCONFIRMED'}
    ask {send 'list';$script:askBusy=$false;fileNotice '查询失败，请检查授权与连接';if($peerID){$answer.Text='查询未完成'}}
    engines {fileNotice '无法读取引擎，可尝试关键词'}
    connect {
     $script:connecting=$false
     if($page -eq '同事' -and $sub -eq '联系人'){$codeBox.IsEnabled=$true;$invite.IsExpanded=$true}
     fileNotice '未连接，请检查连接码是否完整、过期或网络不通'
    }
    update {$cache.checking=$false;$cache.updateError=$true;$cache.latest=$null;Show-Update}
    save {fileNotice '未保存，请检查内容或重复笔记'}
    default {fileNotice '读取失败，请刷新重试'}
   }
  }
 }
 $Status.ToolTip=$Status.Text
}
$Bar.Add_MouseLeftButtonDown({if($_.ClickCount -eq 2){Set-Open $false}else{$w.DragMove()}})
$OpenDesk.Add_Click({Open-Workbench})
$Fold.Add_Click({if($deskWindow){$deskWindow.Close();Set-Open $true;return};Set-Open ($Panel.Visibility -ne 'Visible')})
$Pin.Add_Click({$script:holding=!$holding;$Pin.Content=if($holding){'取消固定'}else{'固定展开'}})
$w.Add_MouseEnter({Set-Open $true})
$w.Add_MouseLeave({if(!$holding -and !$script:choosing -and !$Panel.IsKeyboardFocusWithin -and !$staged){Set-Open $false}})
function Invoke-SearchKey($key,$modifiers){
 if(!(($key -eq 'F' -and $modifiers -eq 'Control') -or ($key -eq 'Escape' -and $modifiers -eq 'None'))){return $false}
 foreach($field in $taskSearch,$sessionSearch,$searchBox,$ReviewFilter,$skillSearch){
  if(!$field -or !$field.IsVisible -or !$field.IsEnabled -or !$field.IsDescendantOf($Panel)){continue}
  if($key -eq 'F'){[void]$field.Focus();$field.SelectAll();return $true}
  if($field.IsKeyboardFocusWithin -and $field.Text){$field.Clear();return $true}
 }
 return $false
}
$Panel.Add_PreviewKeyDown({if(Invoke-SearchKey $_.Key ([Windows.Input.Keyboard]::Modifiers)){$_.Handled=$true}})
$w.Add_KeyDown({if($_.Key -eq 'Escape'){Set-Open $false}})
$w.Add_PreviewDrop({param($sender,$e)
 if($e.Data.GetDataPresent([Windows.DataFormats]::FileDrop)){
  $e.Handled=$true
  $files=$e.Data.GetData([Windows.DataFormats]::FileDrop)
  if($files.Count -eq 1){Set-Staged $files[0]}else{fileNotice '每次拖入一项'}
 }
})
$ExitButton.Add_Click({if($deskWindow){$deskWindow.Close()};$w.Close()})
$Reload.Add_Click({if($page -eq '使用记录'){send 'history';return};$script:next=[datetime]::MinValue;send 'list';if($page -eq '工作台'){if($sub -eq '任务'){Invoke-LocalTask}else{send 'desk' 'scan'}};if($sub -eq '审核'){send 'reviews'}elseif($page -in '链接','记忆' -and $sub -ne '写笔记'){send $sourceKey}})
Show-Page '概览'
if($Check){
 function Capture-Panel($name,$window=$w){
  $window.UpdateLayout()
  if($Review.Visibility -eq 'Visible' -and $Review.ActualWidth -lt $Panel.ActualWidth-4){throw 'Review width'}
  $root=$window.Content
  $bitmap=[Windows.Media.Imaging.RenderTargetBitmap]::new([int]$root.ActualWidth,[int]$root.ActualHeight,96,96,[Windows.Media.PixelFormats]::Pbgra32)
  $bitmap.Render($root)
  $encoder=[Windows.Media.Imaging.PngBitmapEncoder]::new()
  $encoder.Frames.Add([Windows.Media.Imaging.BitmapFrame]::Create($bitmap))
  $file=[IO.File]::Create((Join-Path $env:TEMP "mempool-$name.png"))
  try{$encoder.Save($file)}finally{$file.Dispose()}
 }
 function Invoke-Click($btn){$btn.RaiseEvent([Windows.RoutedEventArgs]::new([Windows.Controls.Button]::ClickEvent))}
 $w.Show();Set-Open $true
 render @{kind='meter';data=@{codex=@(@{minutes=300;remaining=82});claude=@(@{minutes=10080;remaining=71});tokens=12800;claudeTokens=3800;output=18240;tasks=@(
  @{client='codex';title='整理多端会话，核对引用与权限';percent=68;start=1000;at=61000;output=1722},
  @{client='claude';title='生成本周产品更新摘要';done=$true;start=1000;at=70000;output=1250})}}
 render @{kind='quota';data=@{state='ready';snapshot=@{buckets=@(@{name='Gemini';windows=@(@{minutes=300;remaining=65})})}}}
 render @{kind='reviewCount';data=2}
 Capture-Panel 'usage'
 Invoke-Click $Body.Children[5].Children[0]
 if($expandedMeter -ne 'Codex'){throw 'Quota expansion'}
 Invoke-Click $Body.Children[4].Children[1]
 if($sub -ne '管理显示'){throw 'Settings'}
 Capture-Panel 'settings'
 $appearance=$Body.Children[3].Child.Children[4]
 $appearance.IsChecked=$true
 Invoke-Click $appearance
 if(!$options.Dark -or $sub -ne '管理显示' -or $appearance -ne $Body.Children[3].Child.Children[4]){throw 'Changing theme must preserve settings'}
 Capture-Panel 'settings-dark'
 Invoke-Click $versionCheck
 if($lastAction -ne 'update' -or $versionCheck.IsEnabled){throw 'Single pending update check'}
 render @{kind='update';data=$version}
 if($versionStatus.Text -ne '已是最新版本'){throw 'Same Windows release'}
 render @{kind='error';data='update'}
 if(!$versionCheck.IsEnabled -or !$versionStatus.Text.StartsWith('未能')){throw 'Update retry'}
 $next=([version]$version).ToString(2)+'.'+(([version]$version).Build+1)
 render @{kind='update';data=$next}
 if(!$versionStatus.Text.Contains($next)){throw 'New Windows release'}
 Capture-Panel 'update-dark'
 if($Scroller.ScrollableHeight -gt 1){throw "Windows update actions require scrolling: $($Scroller.ScrollableHeight)"}
 $appearance.IsChecked=$false
 Invoke-Click $appearance
 Capture-Panel 'update'
 Invoke-Click $Body.Children[1].Child.Children[2].Children[1]
 if($page -ne '工作台' -or $sub -ne '节点' -or !$openPeople){throw 'Open AI assignment from settings'}
 $active=$Body.Children[0]
 render @{kind='update';data='0.0.0'}
 if($active -ne $Body.Children[0] -or $sub -ne '节点'){throw 'Late version check stole the current view'}
 $cache.links=@(
  @{title='测试后台';group='业务后台';site='example.org';key='one';url='https://example.org/shop/console'}
  @{title='告警平台';group='日志与监控';site='example.org';key='two'}
  @{title='项目周报';group='需求与文档';site='example.org';key='three'}
  @{title='开发者文档';group='需求与文档';site='example.org';key='four'}
  @{title='代码发布';group='代码与发布';site='example.org';key='five'}
  @{title='数据库查询';group='数据查询';site='example.org';key='six'}
  @{title='AI 助手';group='AI 工具';site='example.org';key='seven'}
 )
 $options.pinfour=$true
 Invoke-Click $Nav.Children[1]
 Capture-Panel 'links'
 $options.Dark=$true;Set-Theme
 Capture-Panel 'links-dark'
 $options.Dark=$false;Set-Theme
 if((@($results.Children[1].Children|ForEach-Object{$_.Tag}) -join ',') -ne '业务后台,日志与监控,需求与文档,代码与发布,数据查询,AI 工具'){throw 'Category layout changed with sort order'}
 if($results.Children[1].Children[2].Content.sample -ne '开发者文档 · 项目周报'){throw 'Pinned bookmark preview'}
 Invoke-Click $results.Children[1].Children[0]
 if($section -ne '业务后台'){throw 'Category drilldown'}
 Invoke-Click $results.Children[1].Children[0]
 $topic.Text='订单专题'
 render @{kind='links';data=$cache.links}
 if(!$editingLink -or $topic.Text -ne '订单专题'){throw 'Reload discarded topic draft'}
 Invoke-Click $results.Children[$results.Children.Count-1]
 if($options.topicone -ne '订单专题'){throw 'Topic not saved'}
 foreach($needle in 'SHOP/console','订单专题'){
  $searchBox.Text=$needle
  if($results.Children.Count -ne 1 -or $results.Children[0].Children[1].Tag.key -ne 'one'){throw 'Link search'}
 }
 $searchBox.Text='no-match'
 Invoke-Click $results.Children[1]
 if($searchBox.Text -or $results.Children[1].Children.Count -ne 6){throw 'Clear link search'}
 Invoke-Click $results.Children[0].Children[0]
 if($sub -ne '从会话收录'){throw 'Link capture'}
 $cache.notes=@(@{title='结算金额与重试规则';repo='checkout';id='one'},@{title='核对退款回执';repo='个人';id='two'})
 Invoke-Click $Nav.Children[2]
 Invoke-Click $results.Children[0]
 if($lastAction -ne 'detail'){throw 'Note selection'}
 Show-Page '记忆' '审核'
 render @{kind='reviews';data=@(
  @{id='a';repo='checkout';title='付款超时后的重试规则';action='SUPERSEDE';body="适用条件：订单仍在处理中。`n**结论**：网络超时后，先核对首笔付款结果。`n风险：首次请求可能已扣款。";reason='首次请求可能已扣款';before='付款超时后立即重试。';evidence=@('支付流程说明')},
  @{id='b';repo='checkout';title='核对退款回执';action='ADD_RULE';body='核对当前退款进度。';evidence=@()})}
 if($selectedDraft -ne 'a' -or $Approve.Content -ne '替换旧卡'){throw 'Review detail'}
 if((Read-Copy '<USER_REQUEST>order_id</USER_REQUEST><ADDITIONAL_METADATA>hidden') -ne 'order_id'){throw 'Metadata exposed'}
 if($Reading.Children[2].Children[1].Child.Children[1].Text -ne '网络超时后，先核对首笔付款结果' -or $DecisionEffect.Text -notlike '*旧卡保留*'){throw 'Review must prioritize explicit conclusion'}
 if($Reading.Children[3].Children[0].Text -ne '适用条件' -or $Reading.Children[4].Children[0].Text -ne '风险' -or $Reading.Children[5].Header -ne '查看证据 · 1'){throw 'Group conditions and warnings without duplicate reasons'}
 Capture-Panel 'review'
 $short=$cache.reviews[0].before
 $cache.reviews[0].before=('旧版约定先查订单的状态。'*10)
 Show-Topics
 if($Reading.Children[3].Header -ne '展开原记忆' -or $Reading.Children[3].Content.Children[0].Text -ne $cache.reviews[0].before){throw 'Full old note missing'}
 $cache.reviews[0].before=$short
 Show-Topics
 $options.Dark=$true;Set-Theme
 Capture-Panel 'review-replace-dark'
 $options.Dark=$false;Set-Theme
 $ReviewFilter.Text='退款'
 if($Topics.Children.Count -ne 1 -or $Approve.Tag -ne 'b'){throw 'Review search'}
 $ReviewFilter.Text='没有该主题'
 if($Decisions.Visibility -ne 'Collapsed' -or $DecisionEffect.Text){throw 'Stale review action'}
 $cache.list=@()
 Show-Page '同事'
 if(!$invite.IsExpanded -or $joinButton.IsEnabled){throw 'First connection should be open and empty'}
 Capture-Panel 'connect'
 $codeBox.Password='fixture'
 render @{kind='list';data=@()}
 if(!$joinButton.IsEnabled -or $codeBox.SecurePassword.Length -ne 7){throw 'Refresh cleared the invitation'}
 Invoke-Click $joinButton
 if($lastAction -ne 'connect' -or $codeBox.IsEnabled -or $codeBox.SecurePassword.Length){throw 'Connection must clear and disable input'}
 render @{kind='error';data='connect'}
 if(!$codeBox.IsEnabled -or !$invite.IsExpanded){throw 'Connection retry unavailable'}
 $Receipt.Visibility='Collapsed';$Status.Text='Mempool'
 $cache.list=@(@{label='设计组';id='one';layers=@('project','hot');canAsk=$true;canSend=$true;outgoing=@(@{at=[DateTimeOffset]::Now.ToUnixTimeMilliseconds();query='查询共享笔记';outcome='已收到回复';engine='basic'})},@{label='Lin';id='two';canAsk=$false;canSend=$true})
 Invoke-Click $Nav.Children[3]
 Invoke-Click $Body.Children[1].Children[1]
 if($sub -ne '记录' -or $Body.Children.Count -lt 5){throw 'Direction receipts'}
 Show-Page '同事'
 Capture-Panel 'contacts'
 $options.Dark=$true;Set-Theme
 Capture-Panel 'contacts-dark'
 $options.Dark=$false;Set-Theme
 Invoke-Click $people.Children[1].Child.Children[4].Children[1]
 render @{kind='list';data=$cache.list}
 if($sub -ne '记录' -or $receiptPeer -ne 'one' -or $receiptDirection -ne 'outgoing' -or $Body.Children.Count -ne 4){throw 'Refresh lost peer or direction'}
 Capture-Panel 'receipts'
 Show-Page '同事'
 Invoke-Click $people.Children[1].Child.Children[4].Children[0]
 if($sub -ne '权限'){throw 'Sharing'}
 if($shareEngines.IsExpanded -or $Body.Children[2].Child.Children[0].Children[0].Text -ne '已开放 2 类'){throw 'Sharing summary'}
 Capture-Panel 'sharing'
 $shareEngines.IsExpanded=$true
 render @{kind='list';data=$cache.list}
 if(!$shareEngines.IsExpanded){throw 'Lost settings on refresh'}
 $options.Dark=$true;Set-Theme
 Capture-Panel 'sharing-dark'
 $options.Dark=$false;Set-Theme
 Show-Share $cache.list[1]
 if($shareEngines.IsExpanded -or $Body.Children[3].Child.Children[1].IsEnabled){throw 'Unbound preferences'}
 $cache.list[1].auditQuestion=$true
 Show-Share $cache.list[1]
 if(!$Body.Children[3].Child.Children[1].IsEnabled){throw 'Revocation disabled'}
 $cache.list[1].auditQuestion=$false
 Show-Page '同事'
 Invoke-Click $people.Children[1].Child.Children[0]
 render @{kind='ask';data=@{id='two';answer='wrong peer'}}
 if($answer.Text){throw 'Peer isolation'}
 Show-Page '同事' '传文件'
 Capture-Panel 'files-empty'
 Set-Staged 'sample.txt'
 if($lastAction -eq 'send' -or $people.Children[2].Children.Count -ne 2){throw 'Stage before send'}
 Capture-Panel 'files-light'
 $options.Dark=$true;Set-Theme
 Capture-Panel 'files'
 $cache.list[1].label=$cache.list[0].label
 Show-Roster
 if($people.Children[2].Children[1].Content.number -notlike '核对*'){throw 'Duplicate receiver'}
 Capture-Panel 'files-same'
 $script:sending=$true;$script:transferNote='正在发送给设计组，等待对方保存…'
 Show-Page '同事' '传文件'
 render @{kind='received';data=$true}
 if(!$sending -or $people.Children.Count -or !$staged){throw 'Incoming interrupted outgoing'}
 render @{kind='send';data='INVALID'}
 if(!$staged -or $sending -or $transferNote -notmatch '16 MiB'){throw 'Missing invalid file reason'}
 render @{kind='send';data='UNCONFIRMED'}
 if(!$staged -or $transferNote -notmatch '未确认'){throw 'Unconfirmed file cleared'}
 $Receipt.Visibility='Collapsed'
 Capture-Panel 'files-failure'
 render @{kind='send';data='SAVED'}
 if($staged -or $transferNote){throw 'Stale status after delivery'}
 $cache.list[1].label='Lin'
 $Receipt.Visibility='Collapsed';$Status.Text='Mempool'
 Show-Page '概览'
 Capture-Panel 'overview-dark'
 Show-Page '记忆' '审核'
 render @{kind='reviews';data=$cache.reviews}
 Capture-Panel 'review-dark'
 Invoke-Click $Nav.Children[4]
 render @{kind='tasks';data=@{items=@(
  @{id='demo';source='team';title='支付超时后允许重试';state='attention';label='待确认提交';detail='商城服务 · 已完成复核'},
  @{id='active';source='local';title='核对退款回执与订单状态';state='active';revision='1'},
  @{id='local';source='local';title='检查重复提交的处理逻辑';state='todo';revision='1'})}}
 if($Body.Children.Count -lt 4){throw 'Task inbox'}
 Capture-Panel 'tasks'
 $options.Dark=$false;Set-Theme
 Capture-Panel 'tasks-light'
 $options.Dark=$true;Set-Theme
 Invoke-Click $Body.Children[1].Children[1]
 render @{kind='nodes';data=[pscustomobject]@{target='default';available=@('codex','claude','agy');suggested=[pscustomobject]@{design='agy';develop='codex';review='claude';verify='agy'};review='claude';fixes=2;onFailure='repair';skills=@('issue-tracker');jira='issue-tracker';gitlab='';paas=''}}
 if($sub -ne '节点' -or $Body.Children.Count -lt 6 -or !$openPeople){throw 'Agent editor should open first'}
 Invoke-Click $Body.Children[1].Children[1]
 Capture-Panel 'nodes'
 $options.Dark=$false;Set-Theme
 Capture-Panel 'nodes-light'
 $options.Dark=$true;Set-Theme
 if($Body.Children[2].Child.Children[0].Children[2].Children[1].Text -ne 'Claude Code'){throw 'Route label'}
 if($Scroller.ScrollableHeight -gt 1){throw "Save below fold $($Scroller.ScrollableHeight)"}
 Invoke-Click $Body.Children[2].Child.Children[2].Children[1]
 if($nodeDraft.review -ne 'antigravity'){throw 'Review order'}
 1..2|ForEach-Object {Invoke-Click $Body.Children[3].Children[1].Children[0]}
 if($nodeDraft.fixes -ne 0 -or $nodeDraft.onFailure -ne 'pause' -or $Body.Children[4].IsEnabled){throw 'Zero fix limit'}
 Capture-Panel 'pause'
 1..3|ForEach-Object {Invoke-Click $Body.Children[3].Children[1].Children[2]}
 if($nodeDraft.fixes -ne 3 -or $Body.Children[3].Children[1].Children[2].IsEnabled){throw 'Max fix limit'}
 $actions=$Body.Children[$Body.Children.Count-1]
 $saveButton=$actions.Children|Where-Object {$_.Content -eq '保存设置'}
 Invoke-Click $saveButton
 if($lastAction -ne 'saveNodes'){throw 'Save execution route'}
 $script:lastAction=''
 Invoke-Click $Body.Children[1].Children[0]
 Invoke-Click $Body.Children[3].Children[0]
 $rolesCard=$Body.Children[2].Child
 Invoke-Click $rolesCard.Children[2].Children[0]
 if($rolesCard.Children[2].Children[1].Visibility -ne 'Visible' -or $rolesCard.Children[2].Children[1].Children[2].IsEnabled){throw 'Read-only roles'}
 Capture-Panel 'roles-chooser'
 Invoke-Click $rolesCard.Children[2].Children[1].Children[1]
 if($Body.Children[$Body.Children.Count-1].IsEnabled){throw 'Self review'}
 $rolesCard=$Body.Children[2].Child
 Invoke-Click $rolesCard.Children[3].Children[0]
 if($rolesCard.Children[3].Children[1].Children[1].IsEnabled){throw 'Developer cannot review'}
 Invoke-Click $rolesCard.Children[3].Children[1].Children[0]
 if(!$Body.Children[$Body.Children.Count-1].IsEnabled -or $nodeDraft.assignment.develop -ne 'claude'){throw 'Select developer'}
 Capture-Panel 'roles-dark'
 $options.Dark=$false;Set-Theme
 Capture-Panel 'roles-light'
 if($Scroller.ScrollableHeight -gt 1){throw "AI settings exceed available space $($Scroller.ScrollableHeight)"}
 $options.Dark=$true;Set-Theme
 Invoke-Click $Body.Children[$Body.Children.Count-1]
 if($lastAction -ne 'saveNodes'){throw 'Save route'}
 Invoke-Click $Body.Children[3].Children[1]
 Invoke-Click $Body.Children[1].Children[2]
 Capture-Panel 'plugins'
 $options.Dark=$false;Set-Theme
 Capture-Panel 'plugins-light'
 $options.Dark=$true;Set-Theme
 $nodeDraft.gitlab='archived-source-control-integration-for-long-names'
 Show-Nodes $true
 Capture-Panel 'missing-plugin'
 if($Body.Children[2].Child.Children[1].Children[1].ToolTip -notlike '本机未找到*'){throw 'Missing local Skill'}
 $nodeDraft.gitlab=''
 Invoke-Click $Body.Children[2].Child.Children[2].Children[1]
 Capture-Panel 'skills'
 $skillSearch.Text='tracker'
 Invoke-Click $skillRows.Children[0]
 if($nodeDraft.paas -ne 'issue-tracker'){throw 'Local Skill selection'}
 Invoke-Click $Body.Children[$Body.Children.Count-1]
 if($lastAction -ne 'saveNodes'){throw 'Save nodes'}
 $script:nodeID='demo';$script:nodeTitle='核对订单回执'
 Show-Nodes
 Capture-Panel 'route-task'
 if($Body.Children[2].Child.Children[0].Children[0].Visibility -ne 'Collapsed'){throw 'Design is not editable for existing tasks'}
 $script:nodeID='default';$script:nodeTitle='新任务默认设置'
 $nodeDraft.available=@('codex','claude')
 $nodeDraft.suggested=[pscustomobject]@{design='claude';develop='codex';review='claude';verify='claude'}
 $nodeDraft.assignment=$null
 Show-Nodes -people $true
 $confirm=$Body.Children[$Body.Children.Count-1]
 if($nodeDraft.assignment -or $confirm.Content -ne '采用推荐并保存'){throw 'Do not apply a suggestion without a click'}
 Capture-Panel 'roles-two'
 Show-Nodes
 $confirm=$Body.Children[$Body.Children.Count-1]
 $lane=$Body.Children[2].Child.Children[0]
 if($nodeDraft.assignment -or $confirm.Content -ne '采用推荐并保存' -or $lane.DataContext.verify -ne 'Claude Code'){throw 'Keep the two-provider route in preview'}
 Capture-Panel 'route-two'
 Show-Nodes $true
 if($nodeDraft.assignment -or $Body.Children[$Body.Children.Count-1].Content -ne '保存设置'){throw 'Plugin save must not silently adopt a route'}
 Show-Nodes
 Invoke-Click $Body.Children[$Body.Children.Count-1]
 if((Node-Problem) -or $nodeDraft.assignment.verify -ne 'claude'){throw 'Two-provider route'}
 $nodeDraft.available=@()
 Show-Nodes -people $true
 if($Body.Children[$Body.Children.Count-1].IsEnabled){throw 'Missing providers must block explicit role saving'}
 $nodeDraft.suggested=$null;$nodeDraft.assignment=$null
 Show-Nodes -people $true
 Capture-Panel 'roles-empty'
 if($Body.Children[$Body.Children.Count-1].Content -ne '仅保存偏好'){throw 'Empty roles'}
 Show-Page '工作台'
 $taskSearch.Text='核对'
 $originalSearch=$taskSearch
 $script:taskBusy='list'
 render @{kind='tasks';data=$cache.tasks}
 if($matchesPanel.Children.Count -ne 2 -or $taskSearch -ne $originalSearch){throw 'Keep focused search during task load'}
 $exp=$matchesPanel.Children[1].Child.Children[0]
 [void]$exp.ApplyTemplate()
 $header=$exp.Template.FindName('HeaderSite',$exp)
 $actions=$exp.Template.FindName('ExpandSite',$exp)
 if(!$header -or $actions.Visibility -ne 'Collapsed'){throw 'Task actions initially hidden'}
 $header.SetCurrentValue([Windows.Controls.Primitives.ToggleButton]::IsCheckedProperty,$true)
 if(!$exp.IsExpanded -or $actions.Visibility -ne 'Visible'){throw 'Reveal actions with task header'}
 Invoke-Click $filterRow.Children[1]
 if($taskSearch.Text -ne '核对' -or $filterRow.Children[0].Content -notmatch '1$' -or $matchesPanel.Children.Count -ne 1){throw 'Keep search when switching filters'}
 Invoke-Click $filterRow.Children[0]
 $taskSearch.Text='无匹配'
 if($matchesPanel.Children.Count -ne 1){throw 'Search empty'}
 Edit-LocalTask
 $taskField.Text='测试中的待办'
 $script:taskBusy='list'
 render @{kind='tasks';data=$cache.tasks}
 if(!$Body.Children.Contains($taskField) -or $taskField.Text -ne '测试中的待办'){throw 'Late task list must not erase drafts'}
 Show-Inbox
 Invoke-Click $Body.Children[0].Children[1]
 render @{kind='desk';data=@{enabled=$true;sessions=@(@{session='Review';client='Codex';summary='核对测试结果';handoffs=1;items=@(@{time=123456;kind='chat';title='进度更新';detail='检查完成'})})}}
 Capture-Panel 'desk'
 Invoke-Click $sessionRows.Children[1]
 if($Body.Children.Count -lt 4){throw 'Timeline'}
 $fork=@{peak=2;overlap=350;spans=@(@{agent='claude';start=0;end=500},@{agent='codex';start=150;end=600})}
 Show-Trace @{session='Review';items=@(@{time=123456;kind='tool';handoff='codex';title='并行审查';detail='测试记录';parallel=$fork})} $false
 $steps=$Body.Children[3].Children[2].Children
 if($steps.Count -lt 5 -or $steps[3].Children[2].ColumnDefinitions[1].Width.Value -ne 500){throw 'Parallel timeline'}
 Capture-Panel 'parallel'
 $onlyTools=@{session='文件校验';items=@(@{time=123456;kind='tool';title='读取文件';detail='示例文件';status='ok'})}
 Show-Trace $onlyTools $false
 if($Body.Children.Count -ne 4 -or $Body.Children[2].Text -ne '执行明细'){throw 'Only tools must stay visible'}
 $onlyTools.items+=@{time=123567;kind='tool';title='读取结果';status='error';detail='未找到结果'}
 Show-Trace $onlyTools $false
 if($Body.Children[2].Content -ne '展开 1 条明细' -or $Body.Children[3].DataContext.title -ne '读取结果'){throw 'Keep errors visible'}
 Invoke-Click $Body.Children[2]
 if($Body.Children.Count -ne 5){throw 'Missing tool activity'}
 render @{kind='desk';data=@{enabled=$false}}
 if($Body.Children.Count -ne 4){throw 'Disabled desk'}
 Invoke-Click $OpenDesk
 if(!$deskWindow -or $rail.Children.Count -ne 5){throw 'Workbench navigation'}
 $savedWindow=$deskWindow;Invoke-Click $OpenDesk
 if($deskWindow -ne $savedWindow){throw 'Duplicate workbench'}
 $firstTask=$matchesPanel.Children[1].Child.Children[0].Children[1]
 Invoke-Click $firstTask
 if($lastAction -ne 'tasktrace' -or $traceID -ne 'demo'){throw 'Task selection'}
 $priorRequest=$readRequest
 Invoke-Click $matchesPanel.Children[1].Child.Children[0].Children[1]
 if($readRequest -le $priorRequest){throw 'Selection should start a fresh request'}
 render @{kind='error';data='tasktrace';request=$priorRequest}
 render @{kind='tasktrace';data=@{taskID='demo';session='Old selection'};request=$priorRequest}
 if($traceID -ne 'demo' -or $inspector.Children.Count -ne 1){throw 'Ignore superseded success and error'}
 render @{kind='tasktrace';data=@{taskID='wrong';session='Wrong'}}
 if($inspector.Children.Count -ne 1){throw 'Stale trace'}
 $tick=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
 render @{kind='tasktrace';data=@{taskID='demo';session='支付超时后允许重试';summary='已完成复核 · 待确认提交';items=@(
  @{time=($tick-260000);actor='antigravity';title='方案设计 · agy';kind='chat';detail='明确超时后先核对订单状态，避免重复扣款。'},
  @{time=($tick-190000);actor='codex';title='开发与测试 · Codex';kind='chat';detail='增加订单幂等检查和超时重试测试。'},
  @{time=($tick-50000);actor='claude';title='代码审查 · claude';kind='chat';detail='已核对并发重试与失败回执。'})}}
 if($inspector.Children.Count -lt 7 -or $inspector.Children[4].DataContext.title -cne '方案设计 · AGY' -or $inspector.Children[6].DataContext.title -ne '代码审查 · Claude Code' -or $matchesPanel.Children.Count -lt 2){throw 'Missing inspector'}
 Capture-Panel 'workbench-dark' $deskWindow
 $options.Dark=$false;Set-Theme
 Capture-Panel 'workbench-light' $deskWindow
 $deskWindow.Width=850;$deskWindow.Height=560
 Capture-Panel 'workbench-small' $deskWindow
 $taskSearch.Text='没有匹配的任务'
 if($traceID){throw 'Filter must close a hidden task'}
 $taskSearch.Clear()
 Invoke-Click $rail.Children[1]
 if($sub -ne '时间线'){throw 'Sessions'}
 $c1=@{client='Codex';session='核对退款回执';sessionKey='source-a';summary='检查重试条件';time=$tick;items=@(@{time=$tick;kind='chat';actor='codex';title='核对订单';detail='确认初次扣款状态，再决定是否发起重试。'})}
 $c2=@{client='claude';session='核对退款回执';sessionKey='source-b';summary='复核退款结果';time=($tick-900000);items=@(@{time=($tick-900000);kind='chat';actor='claude';title='检查回执';detail='已核对退款回调与原始交易号。'})}
 $c3=@{client='Antigravity';session='梳理通知流程';sessionKey='source-c';summary='列出通知步骤';time=($tick-1200000);items=@()}
 render @{kind='desk';data=@{enabled=$true;sessions=@($c1,$c2,$c3)}}
 Invoke-Click $sessionRows.Children[2]
 if($selectedSession -ne 'source-b' -or $inspector.Children[3].DataContext.title -ne '检查回执 · Claude Code'){throw 'Selected session'}
 render @{kind='desk';data=@{enabled=$true;sessions=@($c3,$c2,$c1)}}
 if($inspector.Children[3].DataContext.title -ne '检查回执 · Claude Code'){throw 'Session changed on refresh'}
 Capture-Panel 'sessions' $deskWindow
 $options.Dark=$true;Set-Theme
 Capture-Panel 'sessions-dark' $deskWindow
 $options.Dark=$false;Set-Theme
 if($sessionRows.Children[2].Content.Children[2].Text -ne '复核退款结果' -or $sessionRows.Children[1].Content.Children.Count -ne 2){throw 'Disambiguate only repeated titles'}
 $sessionSearch.Text='退款 Claude Code'
 if(!(Invoke-SearchKey 'F' 'Control') -or $sessionSearch.SelectedText -ne $sessionSearch.Text){throw 'Find active sessions field'}
 if(Invoke-SearchKey 'F' 'None'){throw 'Do not swallow typing'}
 if($sessionSearch.IsKeyboardFocusWithin){
  if(!(Invoke-SearchKey 'Escape' 'None') -or $sessionSearch.Text){throw 'Escape clears only the active session query'}
  if(Invoke-SearchKey 'Escape' 'None'){throw 'Second Escape passes through'}
  $sessionSearch.Text='退款 Claude Code'
 }
 if($sessionRows.Children.Count -ne 2 -or $sessionRows.Children[1].Tag.sessionKey -ne 'source-b'){throw 'Session provider search'}
 $sessionSearch.Text='重试条件'
 if($sessionRows.Children.Count -ne 2 -or $inspector.Children[3].DataContext.title -ne '核对订单 · Codex'){throw 'Session summary search'}
 $sessionSearch.Text='没有这一项'
 if($inspector.Children.Count -ne 2){throw 'Hidden session'}
 $sessionSearch.Clear()
 if($inspector.Children[3].DataContext.title -ne '检查回执 · Claude Code'){throw 'Restore session selection'}
 Invoke-Click $rail.Children[2]
 Invoke-Click $results.Children[0]
 render @{kind='detail';data=@{id='one';body='正文'}}
 if($inspector.Children[2].Text -ne '正文'){throw 'Legacy reading'}
 $document=@{id='one';body='按回执核对。';blocks=@(
  @{label='结论';text='按单价 * 数量计算。重试前先核对第一次支付的回执。'},
  @{label='适用条件';text='订单仍在处理中，支付结果未确认。'},
  @{label='风险';text='重复提交可能造成二次扣款。'},
  @{label='SQL';code=$true;text='SELECT * FROM demo;'},
  @{label='证据';text='在沙盒中重复提交同一订单，核对入账次数。'}
 )}
 render @{kind='detail';data=$document}
 Capture-Panel 'knowledge' $deskWindow
 if($inspector.Children[5].Child.Children[1].Text -ne 'SELECT * FROM demo;'){throw 'Code lost'}
 $options.Dark=$true;Set-Theme
 Capture-Panel 'knowledge-dark' $deskWindow
 $options.Dark=$false;Set-Theme
 $searchBox.Text='退款'
 render @{kind='detail';data=$document}
 if($noteID -or $inspector.Children.Count -ne 1){throw 'Filtered note returned'}
 Invoke-Click $results.Children[0]
 render @{kind='error';data='detail'}
 if($noteID -or $lastAction -ne 'notes'){throw 'Read failure recovery'}
 Invoke-Click $rail.Children[3]
 render @{kind='reviews';data=$cache.reviews}
 if($Review.Visibility -ne 'Visible'){throw 'Review'}
 Invoke-Click $rail.Children[4]
 render @{kind='history';data=@{caption='近期';metric='无标注';rows=@()}}
 if($page -ne '使用记录' -or $Body.Children.Count -ne 3){throw 'History'}
 $demoHistory=@{
  stats=@{total=3;found=1;empty=1;failed=1;labeled=1;recall=50}
  rows=@(
   @{id='match';at=1735689600000;agent='Codex';scope='项目库';session='退款状态与回执';query='支付超时后可以直接重试吗';ms=68;outcome='found';gold=@('支付重试','退款核对');recall=0.5;hits=@(@{title='**支付重试**';summary='先核对第一次请求的回执，沿用原幂等键。'})},
   @{id='empty';at=1735689500000;agent='Claude Code';scope='个人库';session='会话未知';query='查询上周项目的验收清单';ms=43;outcome='empty';hits=@()},
   @{id='fail';at=1735689400000;agent='Codex';scope='项目库';query='核对昨天的测试记录';failed=$true;ms=36;outcome='failed';hits=@()}
  )
 }
 render @{kind='history';data=$demoHistory}
 Invoke-Click $Body.Children[3].Child.Children[0]
 if($historyOpen -ne 'match'){throw 'History selection'}
 if($Status.Text -eq '笔记可能已变化，正在刷新列表'){throw 'Note warning leaked into history'}
 $options.Dark=$false;Set-Theme
 Capture-Panel 'history' $deskWindow
 $edit=$Body.Children[3].Child.Children[4].Content.Children[0]
 $edit.Children[1].Text='支付重试'
 Invoke-Click $Body.Children[1].Children[3]
 if($historyFilter -ne 'failed' -or $Body.Children.Count -ne 4){throw 'Failure filter'}
 Invoke-Click $Body.Children[3].Child.Children[0]
 if($Body.Children[3].Child.Children.Count -ne 3){throw 'Cannot label a failed request'}
 Invoke-Click $Body.Children[1].Children[1]
 Invoke-Click $Body.Children[3].Child.Children[0]
 $edit=$Body.Children[3].Child.Children[4].Content.Children[0]
 if($edit.Children[1].Text -ne '支付重试'){throw 'Preserve unsaved labels'}
 Invoke-Click $edit.Children[2]
 if($lastAction -ne 'history' -or $historyPending -ne 'match'){throw 'Wrong history target'}
 render @{kind='history';data=$demoHistory}
 if(!$historyPending -or $historyDrafts.match -ne '支付重试'){throw 'Refresh did not save the label'}
 render @{kind='error';data='historyLabel'}
 if($historyPending -or $historyDrafts.match -ne '支付重试'){throw 'Keep labels after error'}
 $edit=$Body.Children[3].Child.Children[4].Content.Children[0]
 Invoke-Click $edit.Children[2]
 $demoHistory.saved='match'
 $demoHistory.stats.recall=100
 $demoHistory.rows[0].recall=1
 $demoHistory.rows[0].gold=@('支付重试')
 render @{kind='history';data=$demoHistory}
 if($historyPending -or $historyDrafts.ContainsKey('match') -or $Status.Text -ne '已保存标注'){throw 'Matching save'}
 $options.Dark=$true;Set-Theme
 Capture-Panel 'history-dark' $deskWindow
 Show-Page '工作台' '任务'
 if($Status.Text -eq '已保存标注'){throw 'Outdated page status'}
 $count=$Body.Children.Count
 render @{kind='history';data=$demoHistory}
 if($page -ne '工作台' -or $Body.Children.Count -ne $count){throw 'Late history response took over'}

 $deskWindow.Close();$w.UpdateLayout()
 if($deskWindow -or $Panel.Parent -ne $compactHost){throw 'Restore panel'}
 Set-Open $true
 Invoke-Click $Nav.Children[0]
 if($page -ne '概览'){throw 'Compact navigation'}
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
 if([datetime]::Now -ge $script:next){send 'meter';send 'quota';send 'reviewCount';$script:next=[datetime]::Now.AddMinutes(5)}
})
$timer.Start()
send 'list'
try{[void]$w.ShowDialog()}finally{$timer.Stop();$writer.Close();if(!$p.WaitForExit(1200)){$p.Kill()};$p.Dispose()}
