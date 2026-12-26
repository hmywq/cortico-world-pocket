# 第三方来源与许可

- [DTMosken/cortico-world-surfing](https://github.com/DTMosken/cortico-world-surfing) 0.4.2，MIT。取自本机同版本源码。保留原始 [LICENSE](src/surf/LICENSE)。复用网络地址校验、公开 B 站材料、正文与站点搜索模块，裁剪配置、材料类型和回执估算。跳过搜索结果中的无效卡片。未引入页面截图、远程渲染服务、Playwright、登录功能。
- [Pal-AI-Lab/Cortico](https://github.com/Pal-AI-Lab/Cortico) 0.2.22，MIT。开发时使用官方类型与假部署检查，运行时由宿主提供 World API 6。
- [Pal-AI-Lab/Coopanion](https://github.com/Pal-AI-Lab/Coopanion) 本机版本 0.2.28，AGPL-3.0-or-later。仅在本机按白名单读取安装目录中的形象引擎和原生形象帧。仓内未放入这些资源。官方小猫仅作为本地通用适配对照。
- 星璃原形象包 1.0.0，作者按本机清单为文星和星璃。由本机用户提供。演示脚本使用原生骨骼，原始代码与立绘不入库、不发布。
- 直接运行依赖包括 Mozilla Readability 0.6.0（Apache-2.0）、jsdom 27.4.0（MIT）、ipaddr.js 2.5.0（MIT）、Zod 4.3.6（MIT）。准确版本与间接依赖见 pnpm-lock.yaml。第三方包保留自有许可。
- Gemini 完整动作包 0.2.0，来源 hunmer/aboutme-pets，基础角色 lokicorvus/crosspet。仅在本机生成副本，连同 NOTICE.txt 和 ABOUTME-PETS-ATTRIBUTION.md 原样保留。禁商用，未打包到 Git 或 npm 交付物。
- Windows 独立播放组件使用 Microsoft.Web.WebView2 1.0.3537.50。Windows 构建把 SDK 内的 LICENSE.txt 与原始微软签名运行库一起置于 dist/player。B 站使用官方站外播放器，不提取流媒体地址。
- Lucide 0.562.0 的图标随宿主面板打包。原始许可全文如下。

ISC License

Copyright (c) for portions of Lucide are held by Cole Bemis 2013-2023 as part of Feather (MIT). All other copyright (c) for Lucide are held by Lucide Contributors 2025.

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.

---

The MIT License (MIT) (for portions derived from Feather)

Copyright (c) 2013-2023 Cole Bemis

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
