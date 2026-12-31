@echo off
chcp 65001 >nul
title Jouer sur telephone
cd /d "%~dp0"
node jouer-sur-telephone.js
pause
