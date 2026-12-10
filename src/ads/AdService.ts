import { Capacitor } from '@capacitor/core';
import {
  AdMob,
  AdmobConsentStatus,
  BannerAdPluginEvents,
  BannerAdPosition,
  BannerAdSize,
  InterstitialAdPluginEvents,
  RewardAdPluginEvents,
} from '@capacitor-community/admob';
import { audioEngine } from '../engine/AudioEngine';
import { AD_RULES, AD_UNITS, USE_TEST_ADS } from './adConfig';

type Listener = () => void;

/**
 * Single place that talks to AdMob. On the web (dev server / browser) it falls back to a mock
 * so every ad flow can be tested without a phone.
 */
class AdServiceImpl {
  readonly native = Capacitor.isNativePlatform();
  private initialised = false;
  private canRequestAds = false;
  private privacyOptionsRequired = false;

  private interstitialReady = false;
  private rewardedReady = false;
  private rewardedLoading = false;
  private bannerShown = false;
  private bannerWanted = false;

  private resultsSinceInterstitial = 0;
  private lastInterstitialAt = 0;
  private lastRewardedAt = 0;

  /** height in CSS px the banner currently covers at the bottom of the screen */
  bannerHeight = 0;
  private listeners = new Set<Listener>();

  /** web mock: resolves when the fake ad overlay closes */
  mockAd: { kind: 'interstitial' | 'rewarded'; resolve: (rewarded: boolean) => void } | null = null;

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  private emit(): void {
    this.listeners.forEach((l) => l());
  }

  get isPrivacyOptionsRequired(): boolean {
    return this.privacyOptionsRequired;
  }

  get hasRewarded(): boolean {
    return !this.native || this.rewardedReady;
  }

  async init(): Promise<void> {
    if (this.initialised) return;
    this.initialised = true;
    if (!this.native) {
      this.canRequestAds = true;
      return;
    }
    try {
      await AdMob.initialize({ initializeForTesting: USE_TEST_ADS });

      // Google UMP consent (required for EEA/UK users; a no-op elsewhere)
      let info = await AdMob.requestConsentInfo();
      if (info.isConsentFormAvailable && info.status === AdmobConsentStatus.REQUIRED) {
        info = await AdMob.showConsentForm();
      }
      this.canRequestAds = info.canRequestAds;
      this.privacyOptionsRequired =
        String(info.privacyOptionsRequirementStatus) === 'REQUIRED';

      AdMob.addListener(BannerAdPluginEvents.SizeChanged, (size) => {
        this.bannerHeight = this.bannerShown ? size.height : 0;
        this.emit();
      });
      AdMob.addListener(BannerAdPluginEvents.FailedToLoad, () => {
        this.bannerHeight = 0;
        this.emit();
      });
      AdMob.addListener(InterstitialAdPluginEvents.Dismissed, () => {
        this.interstitialReady = false;
        audioEngine.resume();
        void this.loadInterstitial();
      });
      AdMob.addListener(RewardAdPluginEvents.Dismissed, () => {
        this.rewardedReady = false;
        audioEngine.resume();
        void this.loadRewarded();
      });

      if (this.canRequestAds) {
        void this.loadInterstitial();
        void this.loadRewarded();
        if (this.bannerWanted) void this.showBanner();
      }
    } catch (e) {
      console.warn('[ads] init failed', e);
    }
    this.emit();
  }

  /** Re-open the consent form from Settings (GDPR "privacy options" entry point). */
  async openPrivacyOptions(): Promise<void> {
    if (!this.native) return;
    try {
      await AdMob.showPrivacyOptionsForm();
      const info = await AdMob.requestConsentInfo();
      this.canRequestAds = info.canRequestAds;
    } catch (e) {
      console.warn('[ads] privacy options failed', e);
    }
  }

  /* ------------------------------------------------------------------------------- banner */

  async showBanner(): Promise<void> {
    this.bannerWanted = true;
    if (!this.native || !this.canRequestAds || this.bannerShown) return;
    try {
      this.bannerShown = true;
      await AdMob.showBanner({
        adId: AD_UNITS.banner,
        adSize: BannerAdSize.ADAPTIVE_BANNER,
        position: BannerAdPosition.BOTTOM_CENTER,
        margin: 0,
        isTesting: USE_TEST_ADS,
      });
    } catch (e) {
      this.bannerShown = false;
      console.warn('[ads] banner failed', e);
    }
  }

  async hideBanner(): Promise<void> {
    this.bannerWanted = false;
    if (!this.native || !this.bannerShown) return;
    this.bannerShown = false;
    this.bannerHeight = 0;
    this.emit();
    try {
      await AdMob.removeBanner();
    } catch {
      /* ignore */
    }
  }

  /* ------------------------------------------------------------------------- interstitial */

  private async loadInterstitial(): Promise<void> {
    if (!this.native || !this.canRequestAds || this.interstitialReady) return;
    try {
      await AdMob.prepareInterstitial({ adId: AD_UNITS.interstitial, isTesting: USE_TEST_ADS });
      this.interstitialReady = true;
    } catch {
      this.interstitialReady = false;
      setTimeout(() => void this.loadInterstitial(), 60_000);
    }
  }

  /**
   * Call at a natural break (player leaves the result screen). Applies the frequency rules
   * and resolves once the ad (if any) is closed.
   */
  async maybeShowInterstitial(totalMissionsPlayed: number): Promise<void> {
    this.resultsSinceInterstitial++;
    const now = Date.now();
    if (totalMissionsPlayed < AD_RULES.interstitialAfterMissions) return;
    if (this.resultsSinceInterstitial < AD_RULES.interstitialEveryNResults) return;
    if (now - this.lastInterstitialAt < AD_RULES.interstitialMinGapSec * 1000) return;
    if (now - this.lastRewardedAt < AD_RULES.rewardedGraceSec * 1000) return;

    if (!this.native) {
      this.resultsSinceInterstitial = 0;
      this.lastInterstitialAt = now;
      await this.showMock('interstitial');
      return;
    }
    if (!this.interstitialReady) {
      void this.loadInterstitial();
      return;
    }
    this.resultsSinceInterstitial = 0;
    this.lastInterstitialAt = now;
    try {
      audioEngine.suspend();
      await AdMob.showInterstitial();
    } catch {
      audioEngine.resume();
    }
  }

  /* ----------------------------------------------------------------------------- rewarded */

  private async loadRewarded(): Promise<void> {
    if (!this.native || !this.canRequestAds || this.rewardedReady || this.rewardedLoading) return;
    this.rewardedLoading = true;
    try {
      await AdMob.prepareRewardVideoAd({ adId: AD_UNITS.rewarded, isTesting: USE_TEST_ADS });
      this.rewardedReady = true;
    } catch {
      this.rewardedReady = false;
      setTimeout(() => void this.loadRewarded(), 45_000);
    } finally {
      this.rewardedLoading = false;
      this.emit();
    }
  }

  /** Shows a rewarded ad. Resolves true only if the player earned the reward. */
  async showRewarded(): Promise<boolean> {
    if (!this.native) {
      const ok = await this.showMock('rewarded');
      if (ok) this.lastRewardedAt = Date.now();
      return ok;
    }
    if (!this.rewardedReady) {
      void this.loadRewarded();
      return false;
    }
    let rewarded = false;
    const sub = await AdMob.addListener(RewardAdPluginEvents.Rewarded, () => {
      rewarded = true;
    });
    try {
      audioEngine.suspend();
      const item = await AdMob.showRewardVideoAd();
      rewarded = rewarded || !!item;
    } catch {
      rewarded = false;
      audioEngine.resume();
    } finally {
      void sub.remove();
      this.rewardedReady = false;
      this.emit();
    }
    if (rewarded) this.lastRewardedAt = Date.now();
    return rewarded;
  }

  /* ------------------------------------------------------------------------------ web mock */

  private showMock(kind: 'interstitial' | 'rewarded'): Promise<boolean> {
    return new Promise((resolve) => {
      this.mockAd = {
        kind,
        resolve: (r) => {
          this.mockAd = null;
          this.emit();
          resolve(r);
        },
      };
      this.emit();
    });
  }
}

export const AdService = new AdServiceImpl();
