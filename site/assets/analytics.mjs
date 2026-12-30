import { analytics } from './analytics-config.mjs';

function publicPath(path) {
  return path === '/' || path === '/index.html' ? '/' : null;
}

const initialized = new WeakSet();
const unavailable = () => console.warn('[analytics] GA4 unavailable');

export function recordPage(win, config = analytics) {
  try {
    const { navigator, location, document } = win;
    if (!config.enabled || location.origin !== config.origin || initialized.has(win) ||
        navigator.globalPrivacyControl || navigator.doNotTrack === '1' || win.doNotTrack === '1') return;
    const path = publicPath(location.pathname);
    if (!path || !/^G-[A-Z0-9]+$/.test(config.measurementId) ||
        win['ga-disable-' + config.measurementId]) return;

    const source = URL.canParse(document.referrer) ? new URL(document.referrer) : null;
    const page = {
      page_location: config.origin + path,
      page_title: 'Live',
      page_referrer: source && /^https?:$/.test(source.protocol) ? source.origin + '/' : '',
    };
    initialized.add(win);
    const queue = win.dataLayer ??= [];
    function gtag() { queue.push(arguments); }
    gtag('consent', 'default', {
      analytics_storage: 'denied', ad_storage: 'denied',
      ad_user_data: 'denied', ad_personalization: 'denied',
    });
    // Apply these globally before bootstrap. The container can fire before config.
    const settings = {
      send_page_view: false, allow_google_signals: false, allow_ad_personalization_signals: false,
    };
    gtag('set', { ...settings, ...page });
    gtag('js', new Date());
    gtag('config', config.measurementId, settings);
    gtag('event', 'page_view', { ...page, send_to: config.measurementId });

    const script = document.createElement('script');
    script.async = true;
    script.crossOrigin = 'anonymous';
    script.referrerPolicy = 'no-referrer';
    script.src = config.scriptUrl + '?id=' + config.measurementId;
    script.onerror = unavailable;
    document.head.append(script);
  } catch {
    unavailable();
  }
}

if (typeof window !== 'undefined') recordPage(window);
