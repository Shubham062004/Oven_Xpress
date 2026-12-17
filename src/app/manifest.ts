import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Oven Xpress — Campus Artisanal Kitchen',
    short_name: 'Oven Xpress',
    description:
      'Fresh pizzas, sourdough garlic breads, burgers, and campus combos at Lovely Professional University (Food Square).',
    start_url: '/?source=pwa',
    scope: '/',
    display: 'standalone',
    background_color: '#090707',
    theme_color: '#F4511E',
    orientation: 'portrait-primary',
    categories: ['food', 'shopping'],
    icons: [
      {
        src: '/icons/icon-192x192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icons/icon-512x512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icons/icon-maskable-512x512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };
}
