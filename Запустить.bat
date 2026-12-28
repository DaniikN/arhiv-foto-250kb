@echo off
chcp 65001 >nul
title АрхивФото ^< 250 КБ
cd /d "%~dp0"
echo Запуск приложения «АрхивФото ^< 250 КБ»...
python server.py
pause
