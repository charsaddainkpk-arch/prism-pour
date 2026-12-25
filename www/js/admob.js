// Optional native AdMob bridge. The web/PWA build remains ad-free.
const TEST_REWARDED_ID = 'ca-app-pub-3940256099942544/5224354917';
const IS_TEST_AD = TEST_REWARDED_ID.startsWith('ca-app-pub-3940256099942544/');

let registeredPlugin = null;

function plugin() {
  if (registeredPlugin) return registeredPlugin;
  const Capacitor = globalThis.Capacitor;
  if (!Capacitor) return null;
  // Capacitor 9 exposes native plugins through registerPlugin in the bridge.
  if (typeof Capacitor.registerPlugin === 'function') {
    registeredPlugin = Capacitor.registerPlugin('AdMob');
  } else {
    registeredPlugin = Capacitor.Plugins?.AdMob || null;
  }
  return registeredPlugin;
}

async function requestConsent(AdMob) {
  let info = await AdMob.requestConsentInfo();
  if (info.isConsentFormAvailable && info.status === 'REQUIRED') {
    info = await AdMob.showConsentForm();
  }
  return info;
}

let ready = false;
let preparing = null;

async function prepare(AdMob) {
  preparing = AdMob.prepareRewardVideoAd({
    adId: TEST_REWARDED_ID,
    isTesting: IS_TEST_AD,
  }).catch(() => null);
  return preparing;
}

export async function initAds() {
  const AdMob = plugin();
  if (!AdMob) return false;
  try {
    const consent = await requestConsent(AdMob);
    if (!consent?.canRequestAds) return false;
    await AdMob.initialize({ initializeForTesting: IS_TEST_AD });
    ready = true;
    await prepare(AdMob);
    return true;
  } catch (error) {
    console.warn('[prism-pour] AdMob unavailable', error);
    return false;
  }
}

export async function showRewardedAd() {
  const AdMob = plugin();
  if (!AdMob) return false;
  try {
    if (!ready && !await initAds()) return false;
    if (preparing) {
      const loaded = await preparing;
      if (!loaded) await prepare(AdMob);
    } else {
      await prepare(AdMob);
    }
    const reward = await AdMob.showRewardVideoAd();
    // Prepare the next ad after this one is consumed.
    prepare(AdMob);
    return Number(reward?.amount || 1) > 0;
  } catch (error) {
    prepare(AdMob);
    return false;
  }
}
