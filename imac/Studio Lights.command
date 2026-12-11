#!/bin/bash
# Studio Lights — double-click launcher.
# Starts the console shim, then opens the page in the default browser
# (set Arctic Fox as default, or drag the URL into it once it's up).
cd "$(dirname "$0")"
python serve.py &
SHIM=$!
sleep 1
open "http://localhost:8090"
echo "Studio Lights running — close this window to quit."
wait $SHIM
