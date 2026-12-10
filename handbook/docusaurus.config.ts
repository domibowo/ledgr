import { themes as prismThemes } from 'prism-react-renderer'
import type { Config } from '@docusaurus/types'
import type * as Preset from '@docusaurus/preset-classic'

const APP_URL = 'https://ledgr-kxj.pages.dev'

const config: Config = {
  title: 'Handbook Ledgr',
  tagline: 'Dari Excel ke Ledgr, langkah demi langkah',
  favicon: 'img/icon.png',
  // Replace with the handbook's own Cloudflare Pages address once the project exists.
  url: 'https://ledgr-handbook.pages.dev',
  baseUrl: '/',
  onBrokenLinks: 'throw',
  markdown: { hooks: { onBrokenMarkdownLinks: 'throw' } },
  i18n: { defaultLocale: 'id', locales: ['id'] },

  presets: [
    [
      'classic',
      {
        docs: { routeBasePath: '/', sidebarPath: './sidebars.ts' },
        blog: false,
        theme: { customCss: './src/css/custom.css' },
      } satisfies Preset.Options,
    ],
  ],

  themes: [
    [
      '@easyops-cn/docusaurus-search-local',
      { hashed: true, indexBlog: false, docsRouteBasePath: '/', language: ['en'] },
    ],
  ],

  themeConfig: {
    colorMode: { respectPrefersColorScheme: true },
    navbar: {
      title: 'Handbook Ledgr',
      logo: { alt: 'Ledgr', src: 'img/icon.png' },
      items: [{ href: APP_URL, label: 'Buka aplikasi', position: 'right' }],
    },
    footer: {
      style: 'dark',
      copyright:
        'Modul pajak dan penggajian di Ledgr masih beta: alat bantu hitung dan kertas kerja, bukan nasihat pajak. Periksa hasilnya dengan akuntan atau konsultan pajak sebelum melapor.',
    },
    prism: { theme: prismThemes.github, darkTheme: prismThemes.dracula },
  } satisfies Preset.ThemeConfig,
}

export default config
