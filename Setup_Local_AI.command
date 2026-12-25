#!/bin/zsh
# ติดตั้ง Local AI สำหรับ CutPro Studio (ดับเบิลคลิกเพื่อรัน)
# - whisper-cpp + โมเดล large-v3-turbo  → ตัวถอดเสียงสำรอง ใช้เมื่อเครื่องไม่มีตัวถอดเสียงภาษาไทยของ macOS (มีตั้งแต่ macOS 26)
# - Ollama + gemma3:4b                   → ดูและบรรยายภาพ ให้คะแนนช็อต และร่างข้อความ
cd "$(dirname "$0")"

echo "=== CutPro Studio: ติดตั้ง Local AI ==="

# [0] Homebrew (ติดตั้งจาก https://brew.sh ถ้ายังไม่มี)
[ -x /opt/homebrew/bin/brew ] && eval "$(/opt/homebrew/bin/brew shellenv)"
if ! command -v brew >/dev/null 2>&1; then
  echo "\n[0/4] ติดตั้ง Homebrew — ระบบจะถามรหัสผ่านเครื่อง Mac (พิมพ์แล้วจะไม่เห็นตัวอักษร เป็นเรื่องปกติ) แล้วกด Enter"
  /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
  if [ -x /opt/homebrew/bin/brew ]; then
    eval "$(/opt/homebrew/bin/brew shellenv)"
    grep -q 'brew shellenv' ~/.zprofile 2>/dev/null || echo 'eval "$(/opt/homebrew/bin/brew shellenv)"' >> ~/.zprofile
  else
    echo "ติดตั้ง Homebrew ไม่สำเร็จ — ดูข้อความด้านบน แล้วรันไฟล์นี้ใหม่"
    read -k 1 "?กดปุ่มใดก็ได้เพื่อปิด..."
    exit 1
  fi
fi

echo "\n[1/4] whisper-cpp"
command -v whisper-cli >/dev/null 2>&1 || brew install whisper-cpp

echo "\n[2/4] โมเดล Whisper large-v3-turbo (~1.6GB)"
mkdir -p .cache/whisper
MODEL=".cache/whisper/ggml-large-v3-turbo.bin"
if [ ! -s "$MODEL" ]; then
  curl -L --fail --progress-bar -o "$MODEL.part" \
    "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo.bin" \
    && mv "$MODEL.part" "$MODEL" || echo "ดาวน์โหลดโมเดล Whisper ไม่สำเร็จ ลองรันใหม่อีกครั้ง"
else
  echo "มีโมเดลแล้ว ข้าม"
fi

echo "\n[3/4] Ollama"
command -v ollama >/dev/null 2>&1 || brew install ollama
brew services start ollama >/dev/null 2>&1 || (nohup ollama serve >/dev/null 2>&1 &)
for i in {1..15}; do curl -s http://127.0.0.1:11434/api/tags >/dev/null && break; sleep 1; done

echo "\n[4/4] โมเดล gemma3:4b (~3.3GB, อ่านภาพได้ + ภาษาไทย)"
ollama pull gemma3:4b

echo "\n=== เสร็จแล้ว ==="
echo "ปิดแล้วเปิด CutPro Studio ใหม่ (Start_CutPro.command) เพื่อใช้งาน"
read -k 1 "?กดปุ่มใดก็ได้เพื่อปิด..."
