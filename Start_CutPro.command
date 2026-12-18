#!/bin/zsh
cd "$(dirname "$0")"
[ -x /opt/homebrew/bin/brew ] && eval "$(/opt/homebrew/bin/brew shellenv)"
echo "Starting CutPro Studio..."
(sleep 2 && open "http://localhost:5173") &
npm run dev
