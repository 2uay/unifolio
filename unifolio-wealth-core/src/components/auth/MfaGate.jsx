// AAL2 sign-in gate.
//
// Rendered by AuthenticatedApp when the user is signed in but the session is
// still at aal1 and a verified TOTP factor is enrolled (aal2 required). The
// protected app is NOT mounted while this screen is showing — completing the
// challenge upgrades the session to aal2 and AuthContext clears `mfaRequired`,
// which dismisses this gate. `MfaChallenge`'s Cancel signs the user out, which
// drops the session and returns the app to the Welcome page.

import React from 'react';
import ThemedWaveBackground from '@/components/shared/ThemedWaveBackground';
import UnifolioWheelLogo from '@/components/shared/UnifolioWheelLogo';
import MfaChallenge from '@/components/auth/MfaChallenge';

export default function MfaGate() {
  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col items-center justify-center p-4 relative overflow-hidden">
      <ThemedWaveBackground variant="ribbon" className="z-0" />

      <div className="relative z-10 w-full max-w-sm">
        <div className="flex justify-center mb-6">
          <UnifolioWheelLogo size={80} />
        </div>

        <div className="bg-card/72 backdrop-blur-xl border border-border/70 rounded-2xl p-6 shadow-2xl shadow-primary/10">
          {/* onVerified is a no-op: verifyMfaChallenge already clears the gate
              in AuthContext, which unmounts this screen. onCancel is a no-op
              too — MfaChallenge.cancel() signs out, and the sign-out clears
              the gate and returns the user to Welcome. */}
          <MfaChallenge onVerified={() => {}} onCancel={() => {}} />
        </div>
      </div>
    </div>
  );
}
