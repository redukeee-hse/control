# Запуск после node scripts/build-comet.js. Окно браузера для теста не требуется.
$ErrorActionPreference = 'Stop'
$file = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../assets/CometAddress.exe')).Path
$type = [Reflection.Assembly]::LoadFile($file).GetType('CometAddress')
$tests = @{
    'https://www.stepik.org/course/12?foo=1#test' = 'stepik.org'
    'vk.ru/profile' = 'vk.ru'
    'https://a.example.com:8443/path' = 'a.example.com'
    'chrome://settings' = ''
    'file:///C:/test.txt' = ''
    'search string' = ''
    'example.org/?url=https://abc.ru' = 'example.org'
    'https://user:pass@www.EXAMPLE.org/' = 'example.org'
}
foreach ($entry in $tests.GetEnumerator()) {
    if ($type::Domain($entry.Key) -cne $entry.Value) { throw "Unexpected domain for $($entry.Key)" }
}
Write-Output "Domain tests OK ($($tests.Count))"
