import React from 'react';
import { 
  Train, 
  Cpu, 
  ShieldCheck, 
  Zap, 
  Radio, 
  Wrench, 
  GitBranch
} from 'lucide-react';
import LoginForm from '../components/auth/LoginForm';

/**
 * LoginPage Component
 * Responsive split-screen login page for Railway Block AI:
 * - Left Side (~50% desktop): Deep brown background (#3B1F16) with CSS railway track visuals,
 *   golden yellow/orange highlights, system status card, and operational footer.
 * - Right Side (~50% desktop): Warm cream background (#FFF8EE) with centered login form & department quick access.
 */
const LoginPage = () => {
  return (
    <div className="min-h-screen w-full flex flex-col lg:flex-row bg-[#FFF8EE] font-sans overflow-x-hidden">
      
      {/* ========================================================================= */}
      {/* LEFT SIDE: Branding & Railway AI Visual Panel (Hidden on Mobile)         */}
      {/* ========================================================================= */}
      <div className="hidden lg:flex lg:w-1/2 bg-[#3B1F16] text-white flex-col justify-between p-8 xl:p-12 relative overflow-hidden bg-railway-pattern select-none">
        
        {/* Decorative railway tracks SVG pattern in background */}
        <div className="absolute inset-0 pointer-events-none opacity-25">
          <svg className="w-full h-full" xmlns="http://www.w3.org/2000/svg">
            {/* Parallel track lines */}
            <line x1="0" y1="15%" x2="100%" y2="75%" stroke="#F4B942" strokeWidth="2" strokeDasharray="14 8" />
            <line x1="0" y1="18%" x2="100%" y2="78%" stroke="#F4B942" strokeWidth="2" strokeDasharray="14 8" />
            
            <line x1="0" y1="65%" x2="100%" y2="15%" stroke="#F97316" strokeWidth="2" strokeDasharray="16 10" />
            <line x1="0" y1="68%" x2="100%" y2="18%" stroke="#F97316" strokeWidth="2" strokeDasharray="16 10" />
            
            {/* Track nodes */}
            <circle cx="28%" cy="32%" r="5" fill="#F4B942" />
            <circle cx="68%" cy="56%" r="5" fill="#F97316" />
          </svg>
        </div>

        {/* Soft glowing ambient lighting */}
        <div className="absolute -top-20 -left-20 w-96 h-96 rounded-full bg-[#F97316]/20 blur-3xl pointer-events-none" />
        <div className="absolute -bottom-20 -right-20 w-96 h-96 rounded-full bg-[#F4B942]/15 blur-3xl pointer-events-none" />

        {/* Top Brand Tag Header */}
        <div className="relative z-10">
          <div className="inline-flex items-center gap-2.5 px-3.5 py-1.5 rounded-full bg-white/10 backdrop-blur-md border border-[#F4B942]/30 shadow-inner">
            <div className="p-1 rounded-full bg-[#F97316]">
              <Train className="h-3.5 w-3.5 text-white" />
            </div>
            <span className="text-xs font-extrabold tracking-widest uppercase text-[#F4B942]">
              RAILWAY BLOCK AI
            </span>
          </div>
        </div>

        {/* Main Content & CSS/Lucide Railway Visual */}
        <div className="relative z-10 my-auto py-6">
          {/* Headings with Golden Yellow and Orange highlights */}
          <h1 className="text-3xl xl:text-5xl font-black text-white leading-tight tracking-tight mb-4">
            Next-Generation <br />
            <span className="text-[#F4B942]">Railway</span>{' '}
            <span className="text-[#F97316] bg-clip-text text-transparent bg-gradient-to-r from-[#F97316] to-[#F4B942]">
              Intelligence.
            </span>
          </h1>

          {/* Description */}
          <p className="text-stone-300 text-sm xl:text-base leading-relaxed max-w-lg font-normal mb-8">
            Empowering <span className="text-[#F4B942] font-semibold">Engineering</span>,{' '}
            <span className="text-[#F97316] font-semibold">S&T</span> and{' '}
            <span className="text-amber-300 font-semibold">TRD</span> departments with AI-powered intelligence for coordinated railway maintenance and optimized operations.
          </p>

          {/* Railway Visual Container (Pure CSS + Lucide Icons) */}
          <div className="w-full max-w-lg rounded-2xl railway-glass p-5 relative overflow-hidden shadow-2xl">
            <div className="flex items-center justify-between pb-3 mb-4 border-b border-white/10">
              <div className="flex items-center gap-2">
                <Cpu className="h-4 w-4 text-[#F4B942]" />
                <span className="text-xs font-bold uppercase tracking-wider text-white">
                  Corridor Block Optimization
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-[11px] text-amber-300 font-mono">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping"></span>
                ACTIVE MONITORING
              </div>
            </div>

            {/* Department Visual Badges */}
            <div className="grid grid-cols-3 gap-3 mb-4">
              <div className="p-3 rounded-xl bg-white/5 border border-white/10 hover:border-[#F97316]/50 transition-colors">
                <div className="flex items-center justify-between mb-1.5">
                  <Wrench className="h-4 w-4 text-[#F97316]" />
                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#F97316]/20 text-[#F97316]">
                    ENG
                  </span>
                </div>
                <div className="text-xs font-bold text-white">Track Block</div>
                <div className="text-[10px] text-stone-400 font-mono mt-0.5">S-42 Trackbed</div>
              </div>

              <div className="p-3 rounded-xl bg-white/5 border border-white/10 hover:border-[#F4B942]/50 transition-colors">
                <div className="flex items-center justify-between mb-1.5">
                  <Radio className="h-4 w-4 text-[#F4B942]" />
                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#F4B942]/20 text-[#F4B942]">
                    S&T
                  </span>
                </div>
                <div className="text-xs font-bold text-white">Interlocking</div>
                <div className="text-[10px] text-stone-400 font-mono mt-0.5">Signal #108</div>
              </div>

              <div className="p-3 rounded-xl bg-white/5 border border-white/10 hover:border-amber-400/50 transition-colors">
                <div className="flex items-center justify-between mb-1.5">
                  <Zap className="h-4 w-4 text-amber-400" />
                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-400/20 text-amber-300">
                    TRD
                  </span>
                </div>
                <div className="text-xs font-bold text-white">OHE Power</div>
                <div className="text-[10px] text-stone-400 font-mono mt-0.5">25kV Line</div>
              </div>
            </div>

            {/* AI Optimization Matrix Line */}
            <div className="p-3 rounded-xl bg-[#6B3418]/40 border border-[#F4B942]/20 flex items-center justify-between text-xs">
              <div className="flex items-center gap-2">
                <GitBranch className="h-4 w-4 text-[#F4B942]" />
                <span className="text-stone-200 font-medium">Integrated Slot Synchronization</span>
              </div>
              <span className="font-mono text-emerald-400 font-bold">98.4% Efficiency</span>
            </div>
          </div>

          {/* Floating System Status Card */}
          <div className="mt-6 inline-flex items-center gap-4 p-3.5 px-5 rounded-2xl bg-white/10 backdrop-blur-lg border border-white/15 shadow-xl animate-float-slow">
            <div className="relative flex items-center justify-center">
              <div className="w-3 h-3 rounded-full bg-emerald-500"></div>
              <div className="absolute w-5 h-5 rounded-full bg-emerald-500/40 animate-ping"></div>
            </div>
            <div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#F4B942]">
                SYSTEM STATUS
              </div>
              <div className="text-xs font-extrabold text-white">
                Network Optimal
              </div>
            </div>
            <div className="ml-2 pl-3 border-l border-white/20 flex items-center gap-1 text-[11px] text-stone-300 font-medium">
              <ShieldCheck className="h-4 w-4 text-[#F4B942]" />
              <span>AI Active</span>
            </div>
          </div>
        </div>

        {/* Footer Text */}
        <div className="relative z-10 pt-4 border-t border-white/10 flex items-center justify-between text-[11px] font-bold text-stone-400 tracking-wider">
          <span>OPERATIONAL EXCELLENCE</span>
          <span>•</span>
          <span>AI-POWERED OPERATIONS</span>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* RIGHT SIDE: Login Form Container (Centered Form on Desktop & Mobile)     */}
      {/* ========================================================================= */}
      <div className="w-full lg:w-1/2 bg-[#FFF8EE] flex flex-col justify-between p-6 sm:p-10 lg:p-12 min-h-screen bg-warm-pattern">
        
        {/* Compact header for mobile view when left panel is hidden */}
        <div className="lg:hidden flex items-center justify-between pb-6 mb-4 border-b border-[#6B3418]/15">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-[#3B1F16] text-[#F4B942]">
              <Train className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-extrabold text-[#3B1F16] leading-none">
                RAILWAY BLOCK AI
              </h1>
              <p className="text-[10px] font-semibold text-[#6B3418] mt-1">
                Next-Generation Intelligence
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#6B3418]/10 text-[#6B3418] text-[10px] font-bold">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
            v1.0.0
          </div>
        </div>

        {/* Form Container vertically & horizontally centered */}
        <div className="my-auto py-4 flex flex-col items-center justify-center">
          <LoginForm />
        </div>

        {/* Small Mobile Footer */}
        <div className="lg:hidden pt-4 mt-4 border-t border-[#6B3418]/10 text-center">
          <p className="text-[10px] font-bold text-[#6B3418]/60 tracking-wider uppercase">
            OPERATIONAL EXCELLENCE • AI-POWERED OPERATIONS
          </p>
        </div>
      </div>

    </div>
  );
};

export default LoginPage;
