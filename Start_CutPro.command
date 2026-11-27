#!/bin/zsh
cd "$(dirname "$0")"
echo "Starting CutPro Studio..."
(sleep 2 && open "http://localhost:5173") &
npm run dev
