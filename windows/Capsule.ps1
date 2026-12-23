$ErrorActionPreference='Stop'
Add-Type -AssemblyName PresentationFramework
[xml]$layout=@'
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" Title="Mempool" Width="320" SizeToContent="Height" WindowStyle="None" AllowsTransparency="True" Background="Transparent" Topmost="True" ResizeMode="NoResize" FontFamily="Segoe UI, Microsoft YaHei UI" FontSize="13" Foreground="#F5F7FA">
<Window.Resources>
<Style TargetType="Button"><Setter Property="Background" Value="#8BE7CF"/><Setter Property="BorderThickness" Value="0"/><Setter Property="Foreground" Value="#102521"/><Setter Property="Padding" Value="9,5"/><Setter Property="Cursor" Value="Hand"/></Style>
<Style TargetType="TextBox"><Setter Property="Padding" Value="6"/><Setter Property="Margin" Value="0,5"/><Setter Property="Background" Value="#24282B"/><Setter Property="Foreground" Value="White"/><Setter Property="BorderBrush" Value="#394245"/></Style>
</Window.Resources>
<Border CornerRadius="19" Background="#FA111417" BorderBrush="#353B3F" BorderThickness="1" Padding="14,7">
<StackPanel>
<DockPanel Name="Bar" Background="Transparent" Height="26">
<TextBlock Text="●  Mempool" FontWeight="SemiBold" Foreground="#8BE7CF" VerticalAlignment="Center"/>
<Button Name="Exit" DockPanel.Dock="Right" Content="×" Background="Transparent" Foreground="White" ToolTip="退出"/>
<TextBlock Name="Summary" Text="读取中…" HorizontalAlignment="Center" VerticalAlignment="Center"/>
</DockPanel>
<Button Name="Receipt" Visibility="Collapsed" Margin="0,6,0,0" HorizontalContentAlignment="Left" Background="#254642" Foreground="White"/>
<StackPanel Name="Panel" Visibility="Collapsed" Margin="0,10,0,8">
<TextBlock Text="用量与额度" FontSize="17" FontWeight="SemiBold"/>
<TextBlock Name="Codex" Margin="0,9" TextWrapping="Wrap"/>
<TextBlock Name="Agy" Text="正在查询 Antigravity CLI…" TextWrapping="Wrap" Foreground="#A4C9FF"/>
<Button Name="HistoryButton" Content="知识库使用情况  ›" Margin="0,6,0,0"/>
<Button Name="Reload" Margin="0,12" Content="刷新用量"/>
<Separator Background="#394245"/>
<TextBlock Text="向同事的知识库提问" FontSize="15" Margin="0,10,0,4"/>
<TextBlock Text="核对两端校验码，仅绑定可信同事。绑定后双向自动收件。" TextWrapping="Wrap" Foreground="#BBC3CC"/>
<PasswordBox Name="Code" Padding="6" Margin="0,6"/>
<Button Name="Connect" Content="连接同事"/>
<ComboBox Name="Peers" Margin="0,10,0,0" DisplayMemberPath="label" Padding="5"/>
<ComboBox Name="Engine" Margin="0,5,0,0" Padding="5" ToolTip="使用对方电脑上的检索引擎"/>
<TextBox Name="Question" MaxLength="120" ToolTip="仅输入简短主题，勿发敏感信息"/>
<Button Name="Ask" Content="查授权笔记"/>
<Button Name="SendFile" AllowDrop="True" Margin="0,6,0,0" Background="#2B343C" Foreground="White" Content="拖入文件或 Skill 文件夹 · 点击选文件"/>
<TextBox Name="Answer" IsReadOnly="True" TextWrapping="Wrap" MaxHeight="126" VerticalScrollBarVisibility="Auto" Text="仅在点击查询时发送主题。"/>
</StackPanel></StackPanel></Border></Window>
'@
$w=[Windows.Markup.XamlReader]::Load(([System.Xml.XmlNodeReader]::new($layout)))
foreach($n in 'Receipt Panel Bar Summary Exit Codex Agy HistoryButton Reload Code Connect Peers Engine SendFile Question Ask Answer'.Split(' ')){Set-Variable -Name $n -Value $w.FindName($n)}
if($args -contains '-Check'){Write-Output 'WPF OK';return}
$w.Left=[Windows.SystemParameters]::WorkArea.Right-344
$w.Top=[Windows.SystemParameters]::WorkArea.Top+22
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
function send($op,$text='',$id='',$engine='basic'){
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
 if($Receipt.Tag){Invoke-Item -LiteralPath (Join-Path $HOME 'Downloads\Mempool')}
 $Receipt.Visibility='Collapsed';$hideReceipt.Stop()
})
function fileNotice($text,$received=$false){
 $Answer.Text=$text
 $Receipt.Tag=$received
 $Receipt.Content=$text
 $Receipt.Visibility='Visible'
 $hideReceipt.Stop();$hideReceipt.Start()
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
$HistoryButton.Add_Click({send 'history'})
function render($msg){
 $v=$msg.data
 switch($msg.kind){
 'history' {showHistory $v}
 'meter' {$Codex.Text="Codex   $(quotaText $v.codex)  ·  今日 $($v.tokens) tokens"}
 'quota' {
  if($v.state -eq 'ready'){
   $lines=foreach($b in $v.snapshot.buckets){"$($b.name)   $(quotaText $b.windows)"}
   $Agy.Text=$lines -join "`n"
   $Summary.Text=@($lines)[0]
  }else{
   $Summary.Text='AGY · 暂无读数'
   $Agy.Text="Antigravity · $($v.state)  请检查 agy 安装与登录"
  }
 }
 'list' {$Peers.ItemsSource=@($v);if($Peers.Items.Count -eq 1){$Peers.SelectedIndex=0}}
 'verify' {$Answer.Text="请双方核对 $v，等待对方确认"}
 'connect' {$Answer.Text='连接成功，请选择同事并输入主题。'}
 'engines' {if($Peers.SelectedItem.id -eq $v.id){$Engine.ItemsSource=@($v.names);$Engine.SelectedIndex=0}}
 'received' {fileNotice '已收到文件 · 打开下载目录' $true}
 'send' {$SendFile.IsEnabled=$true;if($v -eq 'SAVED'){fileNotice '文件已送达'}else{fileNotice '对方未接收或正在忙'}}
 'ask' {$Peers.IsEnabled=$true;$Ask.IsEnabled=$true;$Engine.IsEnabled=$true;$Answer.Text=$v}
 'error' {
   if($v -eq 'receive'){fileNotice '文件接收未完成，请重新发送。';break}
   if($v -eq 'send'){$SendFile.IsEnabled=$true;fileNotice '文件未送达，请检查连接。';break}
   if($v -eq 'ask'){$Peers.IsEnabled=$true;$Ask.IsEnabled=$true;$Engine.IsEnabled=$true}
   if($v -eq 'engines'){$Answer.Text='对方可能离线或版本较旧，可尝试关键词。';break}
   $Answer.Text="操作未完成 ($v)，请检查登录、网络及授权。"}
 }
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
$Bar.Add_MouseLeftButtonDown({if($_.ClickCount -eq 2){$Panel.Visibility='Collapsed'}else{$w.DragMove()}})
$w.Add_MouseEnter({$Panel.Visibility='Visible'})
$w.Add_MouseLeave({if(!$script:choosing -and !$Panel.IsKeyboardFocusWithin -and !$Peers.IsDropDownOpen -and !$Engine.IsDropDownOpen){$Panel.Visibility='Collapsed'}})
$w.Add_KeyDown({if($_.Key -eq 'Escape'){$Panel.Visibility='Collapsed'}})
$Exit.Add_Click({$w.Close()})
$Reload.Add_Click({$script:next=[datetime]::MinValue;send 'list'})
$Connect.Add_Click({send 'connect' ($Code.Password.Trim());$Code.Clear();$Answer.Text='正在连接…'})
$Peers.Add_SelectionChanged({
 $Engine.ItemsSource=@('basic');$Engine.SelectedIndex=0
 $Answer.Text=''
 if($Peers.SelectedItem -and $Peers.SelectedItem.canAsk){send 'engines' '' $Peers.SelectedItem.id}
})
$Ask.Add_Click({
 if(!$Peers.SelectedItem -or !$Question.Text.Trim()){$Answer.Text='请选择同事并输入主题。';return}
 if(!$Peers.SelectedItem.canAsk){$Answer.Text='对方暂未授权提问。';return}
 if($Engine.SelectedItem -eq 'sag2-jev' -and [Windows.MessageBox]::Show('问题和授权片段可能发送至云端评分，继续吗？','Zev','YesNo','Question','No') -ne 'Yes'){return}
 $Peers.IsEnabled=$false;$Ask.IsEnabled=$false;$Engine.IsEnabled=$false
 send 'ask' $Question.Text.Trim() $Peers.SelectedItem.id $Engine.SelectedItem
 $Answer.Text='正在检索…'
})
function sendItem([string]$file){
 if(!$Peers.SelectedItem){$Answer.Text='请先选择同事。';return}
 if([Windows.MessageBox]::Show("原样发送 $file 给 $($Peers.SelectedItem.label)？请确保不含敏感内容。",'发送文件','YesNo','Question','No') -ne 'Yes'){return}
 $SendFile.IsEnabled=$false;send 'send' $file $Peers.SelectedItem.id;$Answer.Text='正在发送…'
}
$SendFile.Add_Drop({param($sender,$eventArgs)
 $files=$eventArgs.Data.GetData([Windows.DataFormats]::FileDrop)
 if($files.Count -eq 1){sendItem $files[0]}else{$Answer.Text='每次拖入一项。'}
})
$SendFile.Add_Click({
 $script:choosing=$true
 try {
  $dlg=New-Object Microsoft.Win32.OpenFileDialog
  if($dlg.ShowDialog($w)){sendItem $dlg.FileName}
 } finally {$script:choosing=$false}
})
$timer.Start()
send 'list'
try{[void]$w.ShowDialog()}finally{$timer.Stop();$writer.Close();if(!$p.WaitForExit(1200)){$p.Kill()};$p.Dispose()}
