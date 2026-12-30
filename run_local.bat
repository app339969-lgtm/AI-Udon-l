@echo off
echo Starting AI-Udon-l P04 Dashboard locally at http://127.0.0.1:8080 ...
echo Test Accounts (Optional Switcher): judge / skill59  ^|  analyst / skill59
start "" "http://127.0.0.1:8080"
python -m http.server 8080 --bind 127.0.0.1 --directory "%~dp0public"
