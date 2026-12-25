// Optional native AdMob bridge. The web/PWA build remains ad-free.
const TEST_REWARDED_ID = 'ca-app-pub-3940256099942544/5224354917';

function plugin() {
  return globalThis.Capacitor?.Plugins?.AdMob || null;
}

let ready = false;
let preparing = null;

export async function initAds() {
  const AdMob = plugin();
  if (!AdMob) return false;
  try {
    await AdMob.initialize({ initializeForTesting: true });
    ready = true;
    preparing = AdMob.prepareRewardVideoAd({
      adId: TEST_REWARDED_ID,
      isTesting: true,
    }).catch(() => null);
    return true;
  } catch (error) {
    console.warn('[prism-pour] AdMob unavailable', error);
    return false;
  }
}

export async function showRewardedAd() {
  const AdMob = plugin();
  if (!AdMob || !ready) return false;
  try {
    if (preparing) await preparing;
    const reward = await AdMob.showRewardVideoAd();
    // Prepare the next ad after this one is consumed.
    preparing = AdMob.prepareRewardVideoAd({
      adId: TEST_REWARDED_ID,
      isTesting: true,
    }).catch(() => null);
    return Number(reward?.amount || 1) > 0;
  } catch (error) {
    preparing = AdMob.prepareRewardVideoAd({
      adId: TEST_REWARDED_ID,
      isTesting: true,
    }).catch(() => null);
    return false;
  }
}
