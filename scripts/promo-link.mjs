#!/usr/bin/env node

import { parseArgs } from 'node:util';

const USAGE = `
生成圣诞树宣传链接

用法：
  npm run promo-link -- --club "理想 i6 车友会" --sponsor "示例车品" \
    --sponsor-url "https://example.com" --mode full

参数：
  --club TEXT          页面左上角的群名 / 车友会名
  --group TEXT         同 --club（别名）
  --sponsor TEXT       商家鸣谢文字
  --sponsor-url URL    商家链接，必须是 http:// 或 https://
  --mode full|none     默认 full：打开直接进入全屏圣诞树；none：保留模式选择页
  --base URL           默认 https://berserkker.github.io/dual-screen-xmas/
  -h, --help           显示帮助
`;

let values;
try {
  ({ values } = parseArgs({
    options: {
      base: { type: 'string' },
      mode: { type: 'string' },
      club: { type: 'string' },
      group: { type: 'string' },
      sponsor: { type: 'string' },
      'sponsor-url': { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
    allowPositionals: false,
  }));
} catch (error) {
  console.error(error.message);
  console.error(USAGE);
  process.exit(1);
}

if (values.help) {
  console.log(USAGE);
  process.exit(0);
}

if (values.club && values.group) {
  console.error('请只使用 --club 或 --group 其中一个。');
  process.exit(1);
}

const base = values.base || 'https://berserkker.github.io/dual-screen-xmas/';
const mode = values.mode || 'full';
if (mode !== 'full' && mode !== 'none') {
  console.error('--mode 只能是 full 或 none。');
  process.exit(1);
}

let url;
try {
  url = new URL(base);
} catch {
  console.error(`--base 不是有效 URL：${base}`);
  process.exit(1);
}
if (url.protocol !== 'http:' && url.protocol !== 'https:') {
  console.error('--base 必须是 http:// 或 https:// 地址。');
  process.exit(1);
}

if (mode === 'full') url.searchParams.set('mode', 'full');

const club = values.club ?? values.group;
if (club) url.searchParams.set('club', club);
if (values.sponsor) url.searchParams.set('sponsor', values.sponsor);

if (values['sponsor-url']) {
  const raw = values['sponsor-url'];
  if (!/^https?:\/\//i.test(raw)) {
    console.error('--sponsor-url 必须包含 http:// 或 https://。');
    process.exit(1);
  }
  try {
    const sponsorUrl = new URL(raw);
    url.searchParams.set('sponsorUrl', sponsorUrl.href);
  } catch {
    console.error(`--sponsor-url 不是有效 URL：${raw}`);
    process.exit(1);
  }
}

console.log(url.toString());
