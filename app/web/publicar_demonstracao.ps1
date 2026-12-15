# Gera a demonstração e a envia para o ramo gh-pages, que o GitHub Pages publica.
# O ramo só tem arquivos gerados, então cada envio substitui o anterior. O ramo main não é tocado.
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$raiz = git -C $PSScriptRoot rev-parse --show-toplevel
$endereco = git -C $raiz remote get-url origin
$nome = git -C $raiz config user.name
$email = git -C $raiz config user.email
$versao = git -C $raiz rev-parse --short HEAD
if (git -C $raiz status --porcelain) { throw 'Há mudanças sem commit. A demonstração precisa corresponder a um commit.' }

# O npm.ps1 avalia $PSScriptRoot de novo, na pasta dele. Por isso a pasta vai numa variável própria
$telas = $PSScriptRoot
npm --prefix $telas run build:demonstracao
$saida = Join-Path $PSScriptRoot 'dist-demonstracao'
New-Item (Join-Path $saida '.nojekyll') -ItemType File -Force | Out-Null

# O build limpa a pasta, então o repositório temporário sempre nasce vazio
git -C $saida init --quiet --initial-branch=gh-pages
git -C $saida config core.autocrlf false
git -C $saida add --all
git -C $saida -c "user.name=$nome" -c "user.email=$email" commit --quiet -m "Publica a demonstração ($versao)"
git -C $saida push --force $endereco gh-pages
