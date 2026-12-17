# Registra una tarea programada diaria (02:00) en Windows Server para ejecutar el respaldo cifrado.
param(
    [string]$ProjectRoot = (Resolve-Path "$PSScriptRoot\..\..").Path
)

$PythonExe = Join-Path $ProjectRoot "backend\.venv\Scripts\python.exe"
$ScriptPath = Join-Path $ProjectRoot "infrastructure\backups\run_daily_backup.py"

$Action = New-ScheduledTaskAction -Execute $PythonExe -Argument "`"$ScriptPath`"" -WorkingDirectory (Join-Path $ProjectRoot "backend")
$Trigger = New-ScheduledTaskTrigger -Daily -At 2:00AM
Register-ScheduledTask -TaskName "JewelryInventoryDailyBackup" -Action $Action -Trigger $Trigger -Description "Respaldo diario cifrado de PostgreSQL y fotografías (retención 30 días)" -Force
Write-Output "Tarea programada 'JewelryInventoryDailyBackup' registrada correctamente."
