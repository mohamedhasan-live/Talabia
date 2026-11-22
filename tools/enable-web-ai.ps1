# رشيد بالذكاء على نسخة الويب (المرحلة الثانية) — يُشغَّل مرة واحدة.
# 1) تسجيل الدخول إلى Supabase: تفتح صفحة في المتصفح، اضغط Authorize وانسخ الرمز الذي يظهر والصقه هنا.
# 2) رفع الدالة talabia-ai (الوسيط الذي يضيف المفاتيح، فلا يصل أي مفتاح إلى المتصفح).
# 3) نقل مفاتيح الذكاء من نسخة الكمبيوتر (المشفّرة) إلى أسرار المشروع في Supabase، دون أن تظهر على الشاشة.
#   powershell -ExecutionPolicy Bypass -File tools\enable-web-ai.ps1
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
$ref = 'nunuomqvppaadsbpakyt'

$logged = $true
try { npx --yes supabase@2 projects list *> $null; if ($LASTEXITCODE -ne 0) { $logged = $false } } catch { $logged = $false }
if (-not $logged) {
  Write-Host '1) تسجيل الدخول إلى Supabase (ستفتح صفحة في المتصفح)...'
  npx --yes supabase@2 login
  if ($LASTEXITCODE -ne 0) { Write-Host 'لم يكتمل تسجيل الدخول.'; exit 1 }
}
Write-Host '2) رفع الدالة talabia-ai...'
npx --yes supabase@2 functions deploy talabia-ai --project-ref $ref --use-api
if ($LASTEXITCODE -ne 0) { Write-Host 'تعذّر رفع الدالة.'; exit 1 }
Write-Host '3) نقل مفاتيح الذكاء إلى أسرار المشروع...'
node tools\web-ai-secrets.js $ref
if ($LASTEXITCODE -ne 0) { Write-Host 'تعذّر نقل المفاتيح.'; exit 1 }
Write-Host ''
Write-Host 'تم. افتح https://talabia-3gf.pages.dev وحدّث الصفحة: رشيد يجيب بالذكاء على الويب.'
