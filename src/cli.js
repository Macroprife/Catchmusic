#!/usr/bin/env node
/**
 * QQ Music Downloader
 * 用法：node src/cli.js <关键词> [-q m4a|128|320|flac]
 *       node src/cli.js -i  (交互模式)
 */

const readline = require('readline');
const path = require('path');
const fs = require('fs');
const qq = require('./qqmusic');

function parseArgs() {
  const args = process.argv.slice(2);
  const opts = { keyword: '', quality: 'm4a', output: path.join(__dirname, '../output'), interactive: false, select: 0 };
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '-q' || args[i] === '--quality') opts.quality = args[++i];
    else if (args[i] === '-o' || args[i] === '--output') opts.output = args[++i];
    else if (args[i] === '-i' || args[i] === '--interactive') opts.interactive = true;
    else if (args[i] === '--first') opts.select = 1;
    else if (args[i] === '--select') opts.select = parseInt(args[++i]) || 0;
    else if (args[i] === '-h' || args[i] === '--help') { printHelp(); process.exit(0); }
    else if (!args[i].startsWith('-')) opts.keyword = args[i];
  }
  return opts;
}

function printHelp() {
  console.log(`
QQ Music Downloader
────────────────────
用法:  node src/cli.js <关键词> [-q m4a|128|320|flac]
       node src/cli.js -i          交互模式
       node src/cli.js -h          帮助

音质: m4a(默认) | 128 | 320 | flac
示例: node src/cli.js 周杰伦 晴天
`);
}

const ask = (rl, q) => new Promise(r => rl.question(q, r));

// ── 交互模式 ──
async function interactive(quality, output) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  console.log('\n🎵 QQ Music Downloader - 交互模式 (q 退出)\n');

  while (true) {
    const kw = await ask(rl, '🔍 搜索: ');
    if (kw.trim() === 'q') break;
    if (!kw.trim()) continue;
    await searchAndDownload(rl, kw.trim(), quality, output);
    console.log('');
  }
  rl.close();
  console.log('👋 再见');
}

// ── 搜索 + 选择 + 下载 ──
async function searchAndDownload(rl, keyword, quality, output, autoSelect = 0) {
  console.log(`\n🔍 搜索 "${keyword}"...`);
  const results = await qq.search(keyword, 10);
  if (!results.length) { console.log('❌ 无结果'); return; }

  console.log('\n序号 | 歌曲名 - 歌手');
  console.log('─'.repeat(50));
  for (const s of results) console.log(` ${String(s.index).padStart(2)}  | ${s.songname} - ${s.singer}`);

  // 自动选择模式
  if (autoSelect > 0 && autoSelect <= results.length) {
    const song = results[autoSelect - 1];
    console.log(`\n→ 自动选择: ${song.songname} - ${song.singer}`);
    await downloadSong(song, quality, output);
    return;
  }

  // 无 TTY 时自动选第一首
  if (!process.stdin.isTTY) {
    const song = results[0];
    console.log(`\n→ 自动选择 #1: ${song.songname} - ${song.singer}`);
    await downloadSong(song, quality, output);
    return;
  }

  const choice = await ask(rl, '\n选择序号 (回车跳过): ');
  if (!choice.trim()) return;

  const idx = parseInt(choice.trim());
  if (idx < 1 || idx > results.length) { console.log('❌ 无效'); return; }

  const song = results[idx - 1];
  await downloadSong(song, quality, output);
}

// ── 下载单曲 ──
async function downloadSong(song, quality, output) {
  console.log(`\n🎵 ${song.songname} - ${song.singer}`);

  const result = await qq.getPlayUrlWithFallback(song.songmid, quality);
  if (!result) { console.log('   ❌ 所有音质均不可用（可能需VIP）'); return; }

  const qInfo = qq.QUALITY_MAP[result.quality];
  if (result.quality !== quality) console.log(`   ⬇️  降级到 ${qInfo.desc}`);

  const safe = s => s.replace(/[\/\\:*?"<>|]/g, '_');
  const fileName = `${safe(song.songname)} - ${safe(song.singer)}${qInfo.suffix}`;
  const filePath = path.join(output, fileName);

  fs.mkdirSync(output, { recursive: true });
  if (fs.existsSync(filePath)) { console.log(`   ⏭️  已存在: ${fileName}`); return; }

  console.log(`   ⬇️  下载: ${fileName} (${qInfo.desc})`);
  try {
    const buf = await qq.downloadFile(result.url, filePath);
    console.log(`   ✅ 完成: ${(buf.length / 1024 / 1024).toFixed(2)}MB`);
    await writeId3(filePath, song);
  } catch (e) {
    console.log('   ❌ 下载失败:', e.message);
    try { fs.unlinkSync(filePath); } catch {}
  }
}

// ── ID3 标签 ──
async function writeId3(filePath, song) {
  try {
    const NodeID3 = require('node-id3');
    const tags = { title: song.songname, artist: song.singer };
    NodeID3.write(tags, filePath);
    console.log('   🏷️  标签已写入');
  } catch (e) {
    if (e.code !== 'MODULE_NOT_FOUND') console.log('   ⚠️  标签失败:', e.message);
  }
}

// ── 入口 ──
async function main() {
  const opts = parseArgs();
  if (opts.interactive || (!opts.keyword && !opts.select)) {
    return interactive(opts.quality, opts.output);
  }
  if (!opts.keyword) { printHelp(); return; }
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  await searchAndDownload(rl, opts.keyword, opts.quality, opts.output, opts.select);
  rl.close();
}

main().catch(e => { console.error('\n❌', e.message); process.exit(1); });
