@echo off
title JOE STORE - Branch Auto-Print Station
cd /d "%~dp0"
echo Starting JOE STORE Branch Auto-Print Station...
node scripts/branch_print_agent.mjs --replace
pause
