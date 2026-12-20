/* 小程序静态自检：JSON 严格性、页面文件齐备、WXML 表达式限制、事件处理函数存在性 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', 'miniprogram');
const problems = [];
const warnings = [];

function walk(dir, out) {
  for (const name of fs.readdirSync(dir)) {
    if (name === 'node_modules' || name === 'assets') continue;
    const full = path.join(dir, name);
    const st = fs.statSync(full);
    if (st.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

const files = walk(ROOT, []);
const jsonFiles = files.filter((f) => f.endsWith('.json'));
for (const f of jsonFiles) {
  try {
    JSON.parse(fs.readFileSync(f, 'utf8'));
  } catch (e) {
    problems.push(`JSON 解析失败: ${path.relative(ROOT, f)} -> ${e.message}`);
  }
}

const appJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'app.json'), 'utf8'));
for (const page of appJson.pages) {
  for (const ext of ['.js', '.json', '.wxml', '.wxss']) {
    const p = path.join(ROOT, page + ext);
    if (!fs.existsSync(p)) problems.push(`页面文件缺失: ${page}${ext}`);
  }
}

const wxmlFiles = files.filter((f) => f.endsWith('.wxml'));
for (const f of wxmlFiles) {
  const text = fs.readFileSync(f, 'utf8');
  const rel = path.relative(ROOT, f);
  const exprs = text.match(/\{\{[\s\S]*?\}\}/g) || [];
  for (const raw of exprs) {
    const expr = raw.slice(2, -2);
    if (expr.includes('?.')) problems.push(`WXML 不支持可选链 ?. : ${rel} -> ${raw}`);
    if (expr.includes('??')) problems.push(`WXML 不支持空值合并 ??: ${rel} -> ${raw}`);
    if (expr.includes('=>')) problems.push(`WXML 不支持箭头函数: ${rel} -> ${raw}`);
    const callMatch = expr.match(/[A-Za-z_$][\w$]*\s*\(/);
    if (callMatch) problems.push(`WXML 表达式中疑似函数调用: ${rel} -> ${raw}`);
  }
  // 标签配对粗检
  const open = (text.match(/<(view|text|button|scroll-view|block)\b/g) || []).length;
  const close = (text.match(/<\/(view|text|button|scroll-view|block)>/g) || []).length;
  const selfClosed = (text.match(/<(view|text|button|scroll-view|block)\b[^>]*\/>/g) || []).length;
  if (open - selfClosed !== close) {
    problems.push(`WXML 标签配对疑似不平衡: ${rel} open=${open} self=${selfClosed} close=${close}`);
  }
  if (/\s(bind|catch)[a-z]+="([^"]+)"/.test(text)) {
    const pageBase = f.replace(/\.wxml$/, '');
    const jsPath = pageBase + '.js';
    if (fs.existsSync(jsPath)) {
      const js = fs.readFileSync(jsPath, 'utf8');
      const handlers = new Set();
      const re = /\s(?:bind|catch)[a-z]+="([^"{}]+)"/g;
      let m;
      while ((m = re.exec(text))) handlers.add(m[1]);
      for (const h of handlers) {
        const pattern = new RegExp(`(^|\\n)\\s{2}${h}\\s*\\(`, 'm');
        if (!pattern.test(js)) problems.push(`事件处理函数未定义: ${rel} -> ${h}`);
      }
    }
  }
  // 本地资源引用检查
  const srcRe = /src="(\/assets\/[^"{}]+)"/g;
  let sm;
  while ((sm = srcRe.exec(text))) {
    const asset = path.join(ROOT, sm[1].replace(/^\//, ''));
    if (!fs.existsSync(asset)) problems.push(`模板资源不存在: ${rel} -> ${sm[1]}`);
  }
}

// JS 中 require 路径检查
const jsFiles = files.filter((f) => f.endsWith('.js'));
for (const f of jsFiles) {
  const text = fs.readFileSync(f, 'utf8');
  const re = /require\(['"](\.[^'"]+)['"]\)/g;
  let m;
  while ((m = re.exec(text))) {
    const target = path.resolve(path.dirname(f), m[1]);
    if (!fs.existsSync(target)) problems.push(`require 路径不存在: ${path.relative(ROOT, f)} -> ${m[1]}`);
  }
  const audioRe = /['"](\/assets\/audio\/[^'"]+)['"]/g;
  while ((m = audioRe.exec(text))) {
    const target = path.join(ROOT, m[1].replace(/^\//, ''));
    if (!fs.existsSync(target) && !m[1].includes('${')) warnings.push(`音频路径未找到: ${path.relative(ROOT, f)} -> ${m[1]}`);
  }
}

console.log(`检查文件数: ${files.length} (json ${jsonFiles.length}, wxml ${wxmlFiles.length}, js ${jsFiles.length})`);
if (warnings.length) console.log('提示:\n' + warnings.map((w) => '  - ' + w).join('\n'));
if (problems.length) {
  console.log('发现问题:\n' + problems.map((p) => '  - ' + p).join('\n'));
  process.exit(1);
} else {
  console.log('静态检查全部通过');
}
