/**
 * 本地生成 miniprogram_npm 产物（等价于微信开发者工具「构建 npm」的目录拷贝步骤）。
 * 仅复制安装包 package.json#miniprogram 指定的 miniprogram_dist 目录，不改写 SDK 内容。
 * 发布流程仍会执行官方 npm 构建；本脚本用于本地预览与 Node 侧加载最终产物。
 */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..', 'miniprogram');
const pkgDir = path.join(root, 'node_modules', '@tencent-ai', 'workbuddy-cloud-sdk');
const pkg = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8'));
const distDir = path.join(pkgDir, pkg.miniprogram || 'miniprogram_dist');
const outDir = path.join(root, 'miniprogram_npm', '@tencent-ai', 'workbuddy-cloud-sdk');

if (!fs.existsSync(distDir)) {
  console.error('SDK miniprogram dist not found:', distDir);
  process.exit(1);
}

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

for (const name of fs.readdirSync(distDir)) {
  const src = path.join(distDir, name);
  const dest = path.join(outDir, name);
  if (fs.statSync(src).isFile()) fs.copyFileSync(src, dest);
}

const entry = fs.readdirSync(distDir).find((n) => n.endsWith('.js'));
const outPkg = {
  name: pkg.name,
  version: pkg.version,
  main: entry || 'miniprogram.js',
};
fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify(outPkg, null, 2));

console.log('built', path.relative(root, outDir));
console.log('files', fs.readdirSync(outDir).join(', '));
console.log('version', pkg.version);
