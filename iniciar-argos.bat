@echo off
rem Abre o Argos no Windows: de dois cliques neste arquivo.
rem Na primeira vez instala as dependencias e cria o .env.
cd /d "%~dp0"
title Argos
where node >nul 2>nul || (echo Instale o Node.js LTS em https://nodejs.org e rode de novo. & pause & exit /b 1)
if not exist node_modules (echo Instalando dependencias, so na primeira vez... & call npm install --no-audit --no-fund || (pause & exit /b 1))
if not exist .env (copy .env.example .env >nul & echo Criei o arquivo .env. Coloque sua chave em ANTHROPIC_API_KEY e abra de novo. & notepad .env & exit /b 0)
rem Abre o navegador 3 segundos depois, quando o servidor ja respondeu.
start "" /min cmd /c "timeout /t 3 >nul & start http://localhost:3000"
echo Para desligar o Argos, feche esta janela.
call npm start
pause
