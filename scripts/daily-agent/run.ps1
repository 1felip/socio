# Agente diário do Sócio: roda o Claude Code sem interação, confere, faz push e manda email.
# Uso: powershell -NoProfile -ExecutionPolicy Bypass -File scripts\daily-agent\run.ps1 [-TestEmail] [-Commits 3]
param(
  [switch]$TestEmail,
  [int]$Commits = 0
)

$ErrorActionPreference = 'Continue'
$OutputEncoding = New-Object System.Text.UTF8Encoding($false)
[Console]::OutputEncoding = $OutputEncoding

$repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$runs = Join-Path $PSScriptRoot 'runs'
New-Item -ItemType Directory -Force -Path $runs | Out-Null
$stamp = Get-Date -Format 'yyyy-MM-dd_HHmm'
$log = Join-Path $runs "$stamp.log"

function Log($msg) { Add-Content -Path $log -Encoding UTF8 -Value "[$(Get-Date -Format 'HH:mm:ss')] $msg" }

function Get-UserEnv($name) {
  $v = [Environment]::GetEnvironmentVariable($name, 'Process')
  if (-not $v) { $v = [Environment]::GetEnvironmentVariable($name, 'User') }
  return $v
}

function Send-Report($subject, $body) {
  $user = Get-UserEnv 'SOCIO_SMTP_USER'
  $pass = Get-UserEnv 'SOCIO_SMTP_PASS'
  $to = Get-UserEnv 'SOCIO_MAIL_TO'
  if (-not $to) { $to = $user }
  if (-not $user -or -not $pass) { Log "Email NÃO enviado: faltam SOCIO_SMTP_USER/SOCIO_SMTP_PASS. Assunto: $subject"; return }
  try {
    $msg = New-Object System.Net.Mail.MailMessage($user, $to)
    $msg.Subject = $subject
    $msg.SubjectEncoding = [System.Text.Encoding]::UTF8
    $msg.Body = $body
    $msg.BodyEncoding = [System.Text.Encoding]::UTF8
    $smtp = New-Object System.Net.Mail.SmtpClient('smtp.gmail.com', 587)
    $smtp.EnableSsl = $true
    $smtp.Credentials = New-Object System.Net.NetworkCredential($user, $pass)
    $smtp.Send($msg)
    Log "Email enviado: $subject"
  } catch {
    Log "Falha ao enviar email: $($_.Exception.Message)"
  }
}

function GitOut { & git.exe -C $repo @args 2>&1 | Out-String }

if ($TestEmail) {
  Send-Report '[Sócio] Teste do agente diário' "Se você recebeu isto, o email do agente diário está configurado.`n`nRepo: $repo"
  exit 0
}

# Uma execução por vez
$lock = Join-Path $runs 'run.lock'
if (Test-Path $lock) {
  $age = (Get-Date) - (Get-Item $lock).LastWriteTime
  if ($age.TotalHours -lt 5) { Log 'Outra execução em andamento; saindo.'; exit 0 }
}
Set-Content -Path $lock -Value $PID

try {
  Set-Location $repo
  Log "Início em $repo"

  # 1. Não mexe se você tiver trabalho local não commitado
  $dirty = (git -C $repo status --porcelain | Out-String).Trim()
  if ($dirty) {
    Send-Report '[Sócio] Preciso de você: alterações locais não commitadas' ("O agente diário não rodou hoje porque há alterações não commitadas no repositório. Para não misturar com o seu trabalho, ele só roda com a árvore limpa.`n`nCommite, descarte ou guarde (git stash) e ele roda amanhã.`n`n" + $dirty)
    exit 0
  }

  # 2. Atualiza main
  $branch = (git -C $repo rev-parse --abbrev-ref HEAD).Trim()
  $pull = GitOut pull --ff-only origin main
  if ($LASTEXITCODE -ne 0 -or $branch -ne 'main') {
    Send-Report '[Sócio] Preciso de você: não consegui atualizar a main' "Branch atual: $branch`n`n$pull"
    exit 1
  }
  $before = (git -C $repo rev-parse HEAD).Trim()

  # 3. Roda o Claude Code
  if ($Commits -lt 1 -or $Commits -gt 5) { $Commits = Get-Random -Minimum 1 -Maximum 6 }
  Log "Meta de commits: $Commits"
  $prompt = (Get-Content -Raw -Encoding UTF8 (Join-Path $PSScriptRoot 'prompt.md')).Replace('{{N}}', "$Commits")

  $claude = (Get-Command claude -ErrorAction SilentlyContinue).Source
  if (-not $claude) { $claude = Join-Path $env:USERPROFILE '.local\bin\claude.exe' }
  $errFile = Join-Path $runs "$stamp.claude.err"
  $raw = $prompt | & $claude -p --permission-mode auto --output-format json 2> $errFile | Out-String
  $claudeExit = $LASTEXITCODE
  Set-Content -Path (Join-Path $runs "$stamp.claude.json") -Value $raw -Encoding UTF8

  $result = $null; $cost = ''
  try {
    $json = $raw | ConvertFrom-Json
    $result = $json.result
    if ($json.total_cost_usd) { $cost = ('US$ {0:N2}' -f [double]$json.total_cost_usd) }
  } catch { $result = $null }
  if (-not $result) { $result = "(sem resposta final do agente; código de saída $claudeExit)`n`n" + ((Get-Content -Raw $errFile -ErrorAction SilentlyContinue) | Out-String) }

  # 4. Confere o que foi feito
  $after = (git -C $repo rev-parse HEAD).Trim()
  $newCommits = @()
  if ($after -ne $before) { $newCommits = @(git -C $repo log --oneline "$before..$after") }
  $leftover = (git -C $repo status --porcelain | Out-String).Trim()

  $pushNote = ''
  if ($newCommits.Count -gt 0) {
    Log 'Rodando pnpm check antes do push'
    $check = & pnpm -C $repo check 2>&1 | Out-String
    if ($LASTEXITCODE -eq 0) {
      $push = GitOut push origin main
      if ($LASTEXITCODE -eq 0) { $pushNote = 'Push feito para origin/main.' }
      else { $pushNote = "FALHA no push:`n$push" }
    } else {
      $tail = ($check -split "`n" | Select-Object -Last 40) -join "`n"
      $pushNote = "pnpm check FALHOU, então NÃO fiz push (commits ficaram só locais). Últimas linhas:`n$tail"
    }
  }

  $blocked = $result -match 'STATUS:\s*(bloqueado|parcial)'
  $stat = ''
  if ($newCommits.Count -gt 0) { $stat = GitOut diff --stat "$before..$after" }

  $body = @"
$result

------------------------------------------------------------
Commits ($($newCommits.Count) de $Commits planejados):
$($newCommits -join "`n")

$pushNote

Arquivos alterados:
$stat
"@
  if ($leftover) { $body += "`nATENÇÃO: ficaram alterações não commitadas:`n$leftover`n" }
  if ($cost) { $body += "`nCusto estimado da execução: $cost`n" }
  $body += "`nLog: $log"

  if ($newCommits.Count -gt 0 -and -not $pushNote.StartsWith('Push feito')) {
    $subject = "[Sócio] Preciso de você: $($newCommits.Count) commit(s) sem push"
  } elseif ($newCommits.Count -gt 0 -and $blocked) {
    $subject = "[Sócio] $($newCommits.Count) commit(s) enviados + preciso de você"
  } elseif ($newCommits.Count -gt 0) {
    $subject = "[Sócio] $($newCommits.Count) commit(s) enviados hoje"
  } else {
    $subject = '[Sócio] Preciso de você: não consegui avançar sozinho'
  }
  Send-Report $subject $body
  Log "Fim. Commits: $($newCommits.Count). $pushNote"
}
finally {
  Remove-Item $lock -ErrorAction SilentlyContinue
}
