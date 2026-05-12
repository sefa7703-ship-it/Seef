// Queue a note for NotebookLM. Usage: node add-note.js "your note text"
const fs = require('fs');
const path = require('path');

const QUEUE_DIR = path.join(__dirname, 'queue');
const content = process.argv.slice(2).join(' ').trim();

if (!content) {
  console.error('Usage: node add-note.js <note text>');
  process.exit(1);
}

fs.mkdirSync(QUEUE_DIR, { recursive: true });
const filename = `note-${Date.now()}.txt`;
fs.writeFileSync(path.join(QUEUE_DIR, filename), content, 'utf-8');
console.log(`Queued: ${filename}`);
