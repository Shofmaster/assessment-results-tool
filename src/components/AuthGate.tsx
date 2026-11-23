import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { SignIn, SignUp } from '@clerk/clerk-react';
import {
  useUser,
  useAuth,
  isLocalAuth,
  isSelfHosted,
  isTransientLocalFallback,
  canSwitchAuthProvider,
  switchAuthProvider,
  linkHostedSession,
  canContinueOffline,
  CONFIGURED_AUTH_MODE,
  LocalSignIn,
} from '../auth';
import { toast } from 'sonner';
import { useConvex, useConvexAuth, useQuery } from 'convex/react';
import { setActiveProjectIdGetter, setClerkTokenGetter } from '../services/authToken';
import { useAppStore } from '../store/appStore';
import { clearDriveAuthBridgeDeferred, setDriveAuthBridge } from '../services/driveAuthBridge';
import { useCurrentDbUser, useUpsertUser, useUserSettings } from '../hooks/useConvexData';
import { useLocation, useNavigate } from 'react-router';
import { Link } from 'react-router';
import LandingPage from './landing/LandingPage';
import PublicSeoPage from './public/PublicSeoPage';
import LegalPage from './public/LegalPage';
import { SEO_PAGE_BY_PATH } from '../seo/seoContent';
import { LEGAL_DOC_BY_PATH } from '../legal/legalContent';
import {
  PRODUCT_INTENT_COMPANY_NAME,
  PRODUCT_INTENT_ASSISTIVE_SHORT,
} from '../config/productIntent';
import { setSentryUser, captureMessage } from '../services/sentry';
import { identifyUser, resetAnalytics } from '../services/analytics';
import { useAppSignOut } from '../hooks/useAppSignOut';
import { useProceedWithoutDbUser } from '../hooks/useProceedWithoutDbUser';
import {
  consumeIntentionalSignOut,
  recordSessionOwner,
} from '../services/sessionCleanup';
import { api } from '../../convex/_generated/api';
import { resolveGoogleConfig } from '../utils/googleConfig';
import { getSharedDriveService } from '../services/googleDrive';
import { APP_VERSION } from '../utils/appVersion';

export default function AuthGate({ children }: { children: React.ReactNode }) {
  const { isLoaded, isSignedIn, user } = useUser();
  const { getToken } = useAuth();
  const convex = useConvex();
  const signOutWithCleanup = useAppSignOut();
  const { isAuthenticated } = useConvexAuth();
  const dbUser = useCurrentDbUser();
  const upsertUser = useUpsertUser();
  const userSettings = useUserSettings();
  const driveConnected = useQuery(
    api.googleDriveAuth.hasConnection,
    isAuthenticated ? {} : 'skip',
  );
  const location = useLocation();
  const navigate = useNavigate();
  const wasSignedIn = useRef(false);
  /** Convex can temporarily return `null`/`undefined` while auth or user sync settles; avoid an indefinite spinner. */
  const proceedWithoutDbUser = useProceedWithoutDbUser({ isSignedIn, isAuthenticated, dbUser });
  const [authMode, setAuthMode] = useState<'sign-in' | 'sign-up'>('sign-in');

  // On a self-hosted install running the Clerk provider, "loading" can mean the
  // machine is offline: Clerk's script never arrives and isLoaded never flips.
  // The hosted product has no such state (no internet, no page at all), so this
  // only arms where a local account exists to fall back to.
  const [providerStalled, setProviderStalled] = useState(false);
  useEffect(() => {
    if (isLoaded || isLocalAuth || !isSelfHosted) return;
    // Much sooner when the browser already knows there is no network: waiting
    // the full 12 s for a script that cannot arrive is just a spinner.
    const wait = typeof navigator !== 'undefined' && navigator.onLine === false ? 1_500 : 12_000;
    const timer = setTimeout(() => setProviderStalled(true), wait);
    return () => clearTimeout(timer);
  }, [isLoaded]);

  /**
   * Offline continuation for the hosted account, on a `both` install.
   *
   * ESTABLISH: whenever the hosted account is signed in online, hand its token to
   * the app server for a 30-day local session of the same subject (once per
   * page; the cookie rolls forward on every launch).
   *
   * USE: when Clerk stalls at load, or the connection is lost mid-session, and
   * such a session exists, reload onto the local provider for THIS launch. The
   * person did not choose local accounts - the network did - so the switch is
   * transient and the next launch tries the hosted account again.
   */
  const offlineContinuationEnabled = CONFIGURED_AUTH_MODE === 'both' && !isLocalAuth && canSwitchAuthProvider;
  const hostedSessionLinkedThisPage = useRef(false);
  useEffect(() => {
    if (!offlineContinuationEnabled || !isAuthenticated || !user || hostedSessionLinkedThisPage.current) return;
    hostedSessionLinkedThisPage.current = true;
    void linkHostedSession(() => getToken({ template: 'convex' })).then((result) => {
      if (!result.ok) hostedSessionLinkedThisPage.current = false; // retry on the next auth flap
    });
  }, [offlineContinuationEnabled, isAuthenticated, user, getToken]);

  const continueOffline = () => switchAuthProvider('local', { transient: true });

  useEffect(() => {
    if (!offlineContinuationEnabled || !providerStalled) return;
    // Nobody signed in yet on this page, so any linked subject will do: it is
    // whoever last used the hosted account on this install.
    if (canContinueOffline(null)) continueOffline();
  }, [offlineContinuationEnabled, providerStalled]);

  useEffect(() => {
    if (!offlineContinuationEnabled || !isSignedIn) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const onOffline = () => {
      // Confirm it is not a blip before tearing the page down: Clerk's token has
      // about a minute left, so a few seconds cost nothing.
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        if (navigator.onLine === false && canContinueOffline(user?.id)) continueOffline();
      }, 4_000);
    };
    const onOnline = () => {
      if (timer) clearTimeout(timer);
      timer = null;
    };
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      if (timer) clearTimeout(timer);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, [offlineContinuationEnabled, isSignedIn, user?.id]);

  // Say so, once, when this launch is running offline on the local session.
  const offlineNoticeShown = useRef(false);
  useEffect(() => {
    if (!isTransientLocalFallback || !isAuthenticated || offlineNoticeShown.current) return;
    offlineNoticeShown.current = true;
    toast.message('Working offline', {
      description:
        'No connection to your AeroGap account. You are using the copy on this computer; restart AeroGap when you are back online.',
      duration: 8_000,
    });
  }, [isAuthenticated]);

  // Expose Clerk's token getter to non-React services (e.g. the Claude proxy)
  // so their requests carry an Authorization bearer the serverless guard checks.
  useEffect(() => {
    setClerkTokenGetter((opts) =>
      getToken({ template: 'convex', skipCache: opts?.skipCache }),
    );
    return () => setClerkTokenGetter(null);
  }, [getToken]);

  // Same bridge for the active project, so server-side AI calls can bill the
  // company that owns it. Read lazily from the store rather than subscribed to,
  // so switching projects does not re-run this effect.
  useEffect(() => {
    setActiveProjectIdGetter(() => useAppStore.getState().activeProjectId);
    return () => setActiveProjectIdGetter(null);
  }, []);

  // Wire Google Drive persistent auth before child effects run (useLayoutEffect),
  // so splash/library hydrate can mint from the stored refresh token on reload
  // instead of falling through to a Google account picker. Teardown is deferred
  // so brief Convex auth flaps don't race an in-flight token mint.
  useLayoutEffect(() => {
    if (!isAuthenticated || isSelfHosted) {
      return clearDriveAuthBridgeDeferred();
    }
    setDriveAuthBridge({
      exchangeCode: (code) =>
        convex.action(api.googleDriveAuth.exchangeCode, { code }),
      getAccessToken: () => convex.action(api.googleDriveAuth.getAccessToken, {}),
      disconnect: () => convex.mutation(api.googleDriveAuth.disconnect, {}),
    });
    return clearDriveAuthBridgeDeferred();
  }, [convex, isAuthenticated]);

  // After reload (and when returning to the tab): if this user already connected
  // Drive, mint an access token silently from the stored refresh token.
  useEffect(() => {
    if (!isAuthenticated || isSelfHosted || driveConnected !== true) return;
    const { clientId, apiKey } = resolveGoogleConfig(userSettings);
    if (!clientId || !apiKey) return;
    const service = getSharedDriveService({ clientId, apiKey });
    const hydrate = () => {
      void service.ensureValidToken({ interactive: false }).catch(() => {
        /* not connected or env missing — Settings Connect handles that */
      });
    };
    hydrate();
    const onWake = () => {
      if (document.visibilityState === 'visible') hydrate();
    };
    document.addEventListener('visibilitychange', onWake);
    window.addEventListener('online', onWake);
    return () => {
      document.removeEventListener('visibilitychange', onWake);
      window.removeEventListener('online', onWake);
    };
  }, [isAuthenticated, driveConnected, userSettings]);


  // Sync Clerk user into Convex users table on sign-in
  useEffect(() => {
    if (isAuthenticated && user) {
      const email = user.primaryEmailAddress?.emailAddress;
      if (email) {
        upsertUser({
          clerkUserId: user.id,
          email,
          name: user.fullName || user.firstName || undefined,
          picture: user.imageUrl || undefined,
        }).catch(() => {
          // User may already exist — safe to ignore
        });
      }
    }
  }, [isAuthenticated, user, upsertUser]);

  // Attach the signed-in identity to observability/analytics so error reports and
  // product events are attributable; clear it on sign-out.
  useEffect(() => {
    if (isAuthenticated && user) {
      // Wipes the previous user's in-memory session (Drive OAuth, search
      // caches, drafts) if a DIFFERENT account signs in on this page session.
      recordSessionOwner(user.id);
      const email = user.primaryEmailAddress?.emailAddress;
      setSentryUser({ id: user.id, email });
      identifyUser({ id: user.id, email });
    } else if (!isSignedIn) {
      setSentryUser(null);
      resetAnalytics();
    }
  }, [isAuthenticated, isSignedIn, user]);

  // After a real sign-in from an auth entry point, land on splash.
  // Do NOT treat every remount/refresh as a new login — that broke deep links
  // (every hard navigation to /fleet, /library, etc. bounced back to /splash).
  useEffect(() => {
    const signedIn = Boolean(isSignedIn);
    if (signedIn && !wasSignedIn.current) {
      const authEntry =
        location.pathname === '/sign-in' ||
        location.pathname === '/sign-up' ||
        location.pathname === '/';
      if (authEntry) {
        navigate('/splash', { replace: true });
      }
    }
    wasSignedIn.current = signedIn;
  }, [isSignedIn, navigate, location.pathname]);

  // Diagnostic: record every transition from signed-in → signed-out with enough
  // context to tell a silent session drop (the "search suddenly asks me to log
  // back in" report) apart from an intentional sign-out. Only meaningful once
  // Clerk has loaded, so we gate on isLoaded to skip the initial mount.
  const wasSignedInForDiag = useRef(false);
  useEffect(() => {
    if (!isLoaded) return;
    const signedIn = Boolean(isSignedIn);
    if (wasSignedInForDiag.current && !signedIn) {
      const intentional = consumeIntentionalSignOut();
      captureMessage('auth: session went signed-out', {
        path: location.pathname,
        convexAuthenticated: isAuthenticated,
        intentional,
      });
      // Intentional sign-outs already ran clearLocalSessionData via
      // useAppSignOut. A silent Clerk drop is NOT wiped here: it is almost
      // always the same person signing straight back in, and wiping cost them
      // their Google Drive session (revoked token) on every drop. The wipe
      // for the case that matters — a different account signing in on this
      // page session — happens in recordSessionOwner above.
    }
    wasSignedInForDiag.current = signedIn;
  }, [isLoaded, isSignedIn, isAuthenticated, location.pathname]);

  // Loading state while Clerk initializes
  if (!isLoaded) {
    if (providerStalled && canSwitchAuthProvider) {
      return (
        <div className="flex min-h-dvh items-center justify-center bg-gradient-to-br from-navy-900 to-navy-700 p-4">
          <div className="w-full max-w-md rounded-2xl border border-white/10 bg-white/5 p-8 text-center backdrop-blur">
            <h1 className="text-xl font-poppins font-bold text-white mb-2">
              Online sign-in is not responding
            </h1>
            <p className="text-white/65 font-inter text-sm mb-6">
              Signing in with your AeroGap account needs an internet connection. Check the
              connection and retry, or continue with the copy on this computer.
            </p>
            <div className="flex flex-col items-center gap-3">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="rounded-lg bg-sky/30 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-sky/50"
              >
                Retry
              </button>
              {canContinueOffline(null) ? (
                <button
                  type="button"
                  onClick={continueOffline}
                  className="font-medium text-sky-light hover:text-white transition-colors text-sm"
                >
                  Continue offline with your AeroGap account
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => switchAuthProvider('local')}
                className="font-medium text-white/55 hover:text-white transition-colors text-sm"
              >
                Use a local account instead
              </button>
            </div>
          </div>
        </div>
      );
    }
    return (
      <div className="flex min-h-dvh items-center justify-center bg-gradient-to-br from-navy-900 to-navy-700 p-4">
        <div className="text-center">
          <div className="w-12 h-12 border-4 border-sky/30 border-t-sky rounded-full animate-spin mx-auto mb-4" />
          <p className="text-white/70 font-inter">Loading...</p>
        </div>
      </div>
    );
  }

  // Not signed in.
  if (!isSignedIn) {
    // A self-hosted install has its own sign-in, and none of the public
    // marketing routes below apply to it: there is no anonymous visitor to
    // convert on a machine inside a customer's shop, and a landing page would
    // just be something to click past every morning.
    if (isLocalAuth) {
      return <LocalSignIn />;
    }

    const legalDoc = LEGAL_DOC_BY_PATH.get(location.pathname);
    if (legalDoc) {
      return <LegalPage doc={legalDoc} />;
    }

    // Marketing routes are for the hosted product only. A self-hosted install
    // signing in with a hosted account skips straight to the form.
    if (!isSelfHosted) {
      // Public landing page: marketing-style entry for unauthenticated visitors.
      if (location.pathname === '/') {
        return <LandingPage />;
      }
      const seoPage = SEO_PAGE_BY_PATH.get(location.pathname);
      if (seoPage) {
        return <PublicSeoPage page={seoPage} />;
      }
    }

    // Canonical combined auth path is `/sign-in`. Treat legacy `/login` the same.
    const isAuthPath =
      location.pathname === '/sign-in' || location.pathname === '/login';

    return (
      <div className="flex min-h-dvh items-center justify-center bg-gradient-to-br from-navy-900 to-navy-700 p-4 overflow-auto">
        <a href="#clerk-sign-in" className="skip-link">
          Skip to sign-in form
        </a>
        <div className="w-full min-w-0 max-w-md px-4 sm:px-6" id="clerk-sign-in" data-auth-path={isAuthPath ? 'sign-in' : 'gated'}>
          <div className="text-center mb-6">
            <div className="w-16 h-16 bg-gradient-to-br from-sky to-sky-light rounded-2xl flex items-center justify-center mx-auto mb-4 shadow-lg shadow-sky/20">
              <svg className="w-8 h-8 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" />
              </svg>
            </div>
            <h1 className="text-2xl font-poppins font-bold text-white mb-1">AeroGap</h1>
            <p className="text-white/50 font-inter text-[11px] font-medium tracking-wide uppercase mb-1">{PRODUCT_INTENT_COMPANY_NAME}</p>
            <p className="text-white/55 font-inter text-xs">{PRODUCT_INTENT_ASSISTIVE_SHORT}</p>
          </div>
          {authMode === 'sign-in' ? (
            <SignIn
              routing="hash"
              appearance={{
                // Use the in-app toggle below instead of Clerk's footer link so
                // sign-in and sign-up stay on this single mounted surface.
                elements: { footerAction: 'hidden', footerActionLink: 'hidden' },
              }}
            />
          ) : (
            <SignUp
              routing="hash"
              appearance={{
                elements: { footerAction: 'hidden', footerActionLink: 'hidden' },
              }}
            />
          )}
          <div className="mt-4 text-center text-sm text-white/55">
            {authMode === 'sign-in' ? (
              <>
                New to AeroGap?{' '}
                <button
                  type="button"
                  onClick={() => setAuthMode('sign-up')}
                  className="font-medium text-sky-light hover:text-white transition-colors"
                >
                  Create an account
                </button>
              </>
            ) : (
              <>
                Already have an account?{' '}
                <button
                  type="button"
                  onClick={() => setAuthMode('sign-in')}
                  className="font-medium text-sky-light hover:text-white transition-colors"
                >
                  Sign in
                </button>
              </>
            )}
          </div>
          {canSwitchAuthProvider && (
            // The way back to the offline path. Without it, a user who picked
            // the online account once and later lost their connection would
            // have no route to the local accounts that still work.
            <div className="mt-5 border-t border-white/10 pt-4 text-center text-sm text-white/55">
              <p className="mb-2 text-xs text-white/40">
                Your AeroGap account on this computer. Its companies are mirrored here while you
                are online and stay available when you are not.
              </p>
              <button
                type="button"
                onClick={() => switchAuthProvider('local')}
                className="font-medium text-sky-light hover:text-white transition-colors"
              >
                Use a local account on this machine instead
              </button>
            </div>
          )}
          <p className="text-center text-xs text-white/45 mt-4">v{APP_VERSION} · Assistive models; human approval on every output</p>
          <div className="mt-3 flex items-center justify-center gap-3 text-xs text-white/40">
            <Link to="/privacy" className="hover:text-white/70 transition-colors">Privacy</Link>
            <span aria-hidden="true">·</span>
            <Link to="/terms" className="hover:text-white/70 transition-colors">Terms</Link>
          </div>
        </div>
      </div>
    );
  }

  // Authenticated but waiting for Convex connection or user record.
  // Do not open the app without a user record — that would skip the approval gate.
  if (!isAuthenticated || dbUser === undefined || dbUser === null) {
    if (proceedWithoutDbUser) {
      return (
        <div className="flex min-h-dvh items-center justify-center bg-gradient-to-br from-navy-900 to-navy-700 p-4">
          <div className="w-full max-w-md rounded-2xl border border-white/10 bg-white/5 p-8 text-center backdrop-blur">
            <h1 className="text-xl font-poppins font-bold text-white mb-2">
              Workspace is taking longer than usual
            </h1>
            <p className="text-white/65 font-inter text-sm mb-6">
              {offlineContinuationEnabled && canContinueOffline(user?.id)
                ? 'Your AeroGap account cannot be reached right now. You can keep working with the copy on this computer.'
                : "We couldn't confirm your account yet. Retry, or sign out and try again."}
            </p>
            <div className="flex flex-col items-center gap-3">
              {offlineContinuationEnabled && canContinueOffline(user?.id) ? (
                <button
                  type="button"
                  onClick={continueOffline}
                  className="rounded-lg bg-sky/30 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-sky/50"
                >
                  Continue offline
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => {
                  window.location.reload();
                }}
                className={
                  offlineContinuationEnabled && canContinueOffline(user?.id)
                    ? 'font-medium text-sky-light hover:text-white transition-colors text-sm'
                    : 'rounded-lg bg-sky/30 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-sky/50'
                }
              >
                Retry
              </button>
              <button
                type="button"
                onClick={async () => {
                  await signOutWithCleanup();
                }}
                className="font-medium text-sky-light hover:text-white transition-colors text-sm"
              >
                Sign out
              </button>
            </div>
          </div>
        </div>
      );
    }
    return (
      <div className="flex min-h-dvh items-center justify-center bg-gradient-to-br from-navy-900 to-navy-700 p-4">
        <div className="text-center">
          <div className="w-12 h-12 border-4 border-sky/30 border-t-sky rounded-full animate-spin mx-auto mb-4" />
          <p className="text-white/70 font-inter">Loading your workspace...</p>
        </div>
      </div>
    );
  }

  // Manual approval gate: a signed-in user whose account is still pending (or was
  // rejected) gets a holding screen instead of the app. Grandfathered users have no
  // approvalStatus and pass through. We only gate when we actually have the record.
  const approvalStatus = (dbUser as { approvalStatus?: string } | null | undefined)?.approvalStatus;
  if (approvalStatus === 'pending' || approvalStatus === 'rejected') {
    const rejected = approvalStatus === 'rejected';
    return (
      <div className="flex min-h-dvh items-center justify-center bg-gradient-to-br from-navy-900 to-navy-700 p-4">
        <div className="w-full max-w-md rounded-2xl border border-white/10 bg-white/5 p-8 text-center backdrop-blur">
          <div className="w-16 h-16 bg-gradient-to-br from-sky to-sky-light rounded-2xl flex items-center justify-center mx-auto mb-5 shadow-lg shadow-sky/20">
            <svg className="w-8 h-8 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" />
            </svg>
          </div>
          <h1 className="text-xl font-poppins font-bold text-white mb-2">
            {rejected ? 'Account not approved' : 'Account awaiting approval'}
          </h1>
          <p className="text-white/65 font-inter text-sm mb-6">
            {rejected
              ? 'Your access request was not approved. If you believe this is a mistake, please contact us.'
              : 'Thanks for signing up. An administrator needs to approve your account before you can use AeroGap. You’ll get access as soon as it’s reviewed.'}
          </p>
          <button
            type="button"
            onClick={async () => {
              await signOutWithCleanup();
            }}
            className="font-medium text-sky-light hover:text-white transition-colors text-sm"
          >
            Sign out
          </button>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
