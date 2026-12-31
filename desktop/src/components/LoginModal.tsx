import React, { useEffect, useRef, useState } from 'react';
import { useOverlaySpring } from '../motion/useOverlaySpring';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  User,
  X,
  type LucideIcon,
} from 'lucide-react';
import { loginByPassword, loginBySms, loginQrCheck, loginQrCreate, loginQrKey, sendSmsCode } from '../services/kugou';

type LoginTab = 'qr' | 'sms' | 'pwd';

interface LoginModalProps {
  open: boolean;
  initialTab?: LoginTab;
  onClose: () => void;
  onSuccess: () => void;
}

type Phase = 'loading' | 'wait' | 'scanned' | 'expired' | 'success' | 'error';

const TABS: Array<{ id: LoginTab; label: string; icon: LucideIcon }> = [
  { id: 'qr', label: '扫码登录', icon: QrCode },
  { id: 'sms', label: '验证码登录', icon: Smartphone },
  { id: 'pwd', label: '密码登录', icon: KeyRound },
];

function maskMobile(mobile: string) {
  if (mobile.length !== 11) return mobile;
  return `${mobile.slice(0, 3)}****${mobile.slice(7)}`;
}

export const LoginModal: React.FC<LoginModalProps> = ({ open, initialTab = 'qr', onClose, onSuccess }) => {
  const [tab, setTab] = useState<LoginTab>(initialTab);

  // ---- QR login state ----
  const [phase, setPhase] = useState<Phase>('loading');
  const [qr, setQr] = useState('');
  const [message, setMessage] = useState('');
  const keyRef = useRef('');
  const timerRef = useRef<number | null>(null);
  const aliveRef = useRef(true);
  const successRef = useRef(false);

  // ---- SMS login state ----
  const [smsMobile, setSmsMobile] = useState('');
  const [smsCode, setSmsCode] = useState('');
  const [smsSending, setSmsSending] = useState(false);
  const [smsSubmitting, setSmsSubmitting] = useState(false);
  const [smsCountdown, setSmsCountdown] = useState(0);
  const [smsError, setSmsError] = useState('');
  const [smsHint, setSmsHint] = useState('');

  // ---- Password login state ----
  const [pwdUsername, setPwdUsername] = useState('');
  const [pwdPassword, setPwdPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [pwdSubmitting, setPwdSubmitting] = useState(false);
  const [pwdError, setPwdError] = useState('');
  const [pwdStage, setPwdStage] = useState('');

  const [done, setDone] = useState(false);

  // When the modal opens, jump to the requested tab in the same render pass so the
  // QR polling effect never fires for a tab the user did not ask for.
  const prevOpenRef = useRef(false);
  if (open !== prevOpenRef.current) {
    prevOpenRef.current = open;
    if (open && tab !== initialTab) setTab(initialTab);
  }

  const stopPolling = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  const completeLogin = (msg: string) => {
    if (successRef.current) return;
    successRef.current = true;
    stopPolling();
    setPhase('success');
    setMessage(msg);
    setDone(true);
    window.setTimeout(() => {
      if (aliveRef.current) onSuccess();
    }, 520);
  };

  // ---- QR flow ----
  const createQr = async () => {
    stopPolling();
    setPhase('loading');
    setMessage('');
    setQr('');
    try {
      const { key } = await loginQrKey();
      if (!aliveRef.current) return;
      keyRef.current = key;
      const dataUrl = await loginQrCreate(key);
      if (!aliveRef.current) return;
      setQr(dataUrl);
      setPhase('wait');

      timerRef.current = window.setInterval(async () => {
        if (!aliveRef.current || successRef.current) return;
        try {
          const res = await loginQrCheck(keyRef.current);
          if (!aliveRef.current || successRef.current) return;
          if (res.status === 2) {
            setPhase('scanned');
          } else if (res.status === 4) {
            completeLogin('登录成功，正在同步你的歌单…');
          } else if (res.status === 0) {
            stopPolling();
            setPhase('expired');
          }
        } catch (e) {
          /* transient poll error, keep polling */
        }
      }, 2000);
    } catch (err) {
      if (!aliveRef.current) return;
      setPhase('error');
      setMessage(err instanceof Error ? err.message : '二维码生成失败');
    }
  };

  // reset everything whenever the modal opens
  useEffect(() => {
    if (!open) {
      stopPolling();
      return;
    }
    aliveRef.current = true;
    successRef.current = false;
    setTab(initialTab);
    setPhase('loading');
    setMessage('');
    setQr('');
    setSmsError('');
    setSmsHint('');
    setPwdError('');
    setPwdStage('');
    setDone(false);

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      aliveRef.current = false;
      stopPolling();
      window.removeEventListener('keydown', onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialTab]);

  // start / stop QR polling with tab switches
  useEffect(() => {
    if (!open) return;
    if (tab === 'qr') {
      createQr();
    } else {
      stopPolling();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, tab]);

  // SMS countdown ticker
  useEffect(() => {
    if (smsCountdown <= 0) return;
    const t = window.setInterval(() => {
      setSmsCountdown((c) => (c <= 1 ? 0 : c - 1));
    }, 1000);
    return () => window.clearInterval(t);
  }, [smsCountdown > 0]); // eslint-disable-line react-hooks/exhaustive-deps

  const { mounted, closing, ref: panelRef } = useOverlaySpring(open, { preset: 'heavy', enterY: 8, origin: '50% 50%' });
  if (!mounted) return null;

  const busy = done || smsSubmitting || pwdSubmitting;

  const switchTab = (next: LoginTab) => {
    if (busy || next === tab) return;
    setSmsError('');
    setPwdError('');
    setPwdStage('');
    setTab(next);
  };

  // ---- SMS handlers ----
  const handleSendCode = async () => {
    if (smsSending || smsCountdown > 0) return;
    const mobile = smsMobile.trim();
    if (!mobile) {
      setSmsError('请输入手机号');
      return;
    }
    if (!/^1\d{10}$/.test(mobile)) {
      setSmsError('请输入正确的 11 位手机号');
      return;
    }
    setSmsError('');
    setSmsHint('');
    setSmsSending(true);
    try {
      await sendSmsCode(mobile);
      if (!aliveRef.current) return;
      setSmsCountdown(60);
      setSmsHint(`验证码已发送至 ${maskMobile(mobile)}，请注意查收`);
    } catch (err) {
      if (!aliveRef.current) return;
      setSmsError(err instanceof Error ? err.message : '验证码发送失败，请稍后重试');
    } finally {
      if (aliveRef.current) setSmsSending(false);
    }
  };

  const handleSmsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (smsSubmitting || done) return;
    const mobile = smsMobile.trim();
    const code = smsCode.trim();
    if (!mobile) {
      setSmsError('请输入手机号');
      return;
    }
    if (!/^1\d{10}$/.test(mobile)) {
      setSmsError('请输入正确的 11 位手机号');
      return;
    }
    if (!code) {
      setSmsError('请输入验证码');
      return;
    }
    setSmsError('');
    setSmsSubmitting(true);
    try {
      await loginBySms(mobile, code);
      if (!aliveRef.current) return;
      completeLogin('登录成功，正在同步你的歌单…');
    } catch (err) {
      if (!aliveRef.current) return;
      setSmsError(err instanceof Error ? err.message : '登录失败，请稍后重试');
    } finally {
      if (aliveRef.current) setSmsSubmitting(false);
    }
  };

  // ---- password handlers ----
  const handlePwdSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pwdSubmitting || done) return;
    const username = pwdUsername.trim();
    const password = pwdPassword;
    if (!username) {
      setPwdError('请输入账号');
      return;
    }
    if (!password) {
      setPwdError('请输入密码');
      return;
    }
    setPwdError('');
    setPwdStage('正在登录…');
    setPwdSubmitting(true);
    try {
      await loginByPassword(username, password, {
        onVerifyStage: (stage) => {
          if (aliveRef.current) setPwdStage(stage);
        },
      });
      if (!aliveRef.current) return;
      completeLogin('登录成功，正在同步你的歌单…');
    } catch (err) {
      if (!aliveRef.current) return;
      setPwdError(err instanceof Error ? err.message : '登录失败，请稍后重试');
    } finally {
      if (aliveRef.current) {
        setPwdSubmitting(false);
        setPwdStage('');
      }
    }
  };

  const qrStatusText =
    phase === 'loading'
      ? '正在生成二维码…'
      : phase === 'wait'
        ? '请使用酷狗概念版 App 扫码'
        : phase === 'scanned'
          ? '已扫描，请在手机上确认登录'
          : phase === 'expired'
            ? '二维码已过期，请刷新'
            : phase === 'success'
              ? message
              : message || '加载失败';

  const HeaderIcon = tab === 'qr' ? QrCode : tab === 'sms' ? Smartphone : KeyRound;
  const subtitle =
    tab === 'qr'
      ? '扫码后自动同步账号、歌单与播放权限'
      : tab === 'sms'
        ? '使用手机号 + 验证码快捷登录'
        : '使用酷狗账号登录，可能需要安全验证';

  const successPanel = (
    <div className="flex flex-col items-center justify-center py-14 anim-pop">
      <div className="w-16 h-16 rounded-full bg-emerald-500/90 flex items-center justify-center shadow-[0_14px_36px_rgba(16,185,129,0.4),inset_0_1px_0_rgba(255,255,255,0.4)]">
        <CheckCircle2 className="w-9 h-9 text-white" strokeWidth={2.2} />
      </div>
      <div className="mt-5 text-[19px] font-extrabold tracking-[-0.02em]">登录成功</div>
      <div className="mt-1.5 text-[13px] font-semibold text-white/55">正在同步你的账号与歌单…</div>
    </div>
  );

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center">
      <div className={`absolute inset-0 modal-scrim anim-fade${closing ? ' is-closing' : ''}`} onClick={() => !closing && onClose()} />
      <div ref={panelRef} className="lg lg-edge relative w-[460px] rounded-[32px] p-7">
        <button onClick={onClose} className="icon-btn absolute top-5 right-5 w-8 h-8" title="关闭">
          <X className="w-[18px] h-[18px]" />
        </button>

        <div className="flex items-center gap-3 pr-8">
          <div className="w-11 h-11 rounded-[15px] bg-gradient-to-br from-[#ff5a6e] to-[#e01b45] flex items-center justify-center shadow-[0_8px_22px_rgba(250,45,72,0.4),inset_0_1px_0_rgba(255,255,255,0.4)] shrink-0">
            <HeaderIcon className="w-5 h-5 text-white" strokeWidth={2.4} />
          </div>
          <div className="min-w-0">
            <div className="text-[21px] font-extrabold tracking-[-0.02em]">登录酷狗概念版</div>
            <div className="text-[12.5px] text-white/50 mt-0.5 truncate">{subtitle}</div>
          </div>
        </div>

        {/* Tabs */}
        <div className="mt-5 grid grid-cols-3 gap-1 rounded-[16px] bg-white/[0.06] border border-white/10 p-1">
          {TABS.map(({ id, label, icon: Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => switchTab(id)}
                disabled={busy}
                className={`h-9 rounded-[12px] flex items-center justify-center gap-1.5 text-[13px] font-bold transition-all duration-200 disabled:cursor-default ${
                  active
                    ? 'bg-white/[0.15] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.2),0_4px_12px_rgba(0,0,0,0.25)]'
                    : 'text-white/45 hover:text-white/80 hover:bg-white/[0.05]'
                }`}
              >
                <Icon className="w-[15px] h-[15px]" strokeWidth={2.2} />
                {label}
              </button>
            );
          })}
        </div>

        <div className="mt-6 min-h-[286px] flex flex-col">
          {/* ---------------- QR ---------------- */}
          {tab === 'qr' && (
            <>
              <div className="qr-card keep-color relative mx-auto w-[228px] h-[228px] rounded-[26px] bg-white p-3 shadow-[0_20px_50px_rgba(0,0,0,0.45)]">
                {qr && phase !== 'loading' ? (
                  <img src={qr} alt="登录二维码" className="w-full h-full object-contain rounded-[16px]" draggable={false} />
                ) : (
                  <div className="w-full h-full rounded-[16px] bg-slate-100 flex items-center justify-center">
                    <Loader2 className="w-8 h-8 text-slate-400 animate-spin" />
                  </div>
                )}

                {(phase === 'expired' || phase === 'error') && (
                  <button
                    onClick={createQr}
                    className="absolute inset-0 rounded-[26px] bg-slate-900/70 backdrop-blur-sm flex flex-col items-center justify-center gap-2 text-white"
                  >
                    <RefreshCw className="w-7 h-7" />
                    <span className="text-[13.5px] font-bold">点击刷新二维码</span>
                  </button>
                )}

                {phase === 'scanned' && (
                  <div className="absolute inset-0 rounded-[26px] bg-slate-900/72 backdrop-blur-sm flex flex-col items-center justify-center gap-2 text-white">
                    <CheckCircle2 className="w-9 h-9 text-emerald-400" />
                    <span className="text-[14px] font-bold">请在手机上确认登录</span>
                  </div>
                )}

                {phase === 'success' && (
                  <div className="absolute inset-0 rounded-[26px] bg-emerald-500/88 flex flex-col items-center justify-center gap-2 text-white">
                    <CheckCircle2 className="w-10 h-10" />
                    <span className="text-[15px] font-extrabold">登录成功</span>
                  </div>
                )}
              </div>

              <div className="mt-5 flex items-center justify-center gap-2 text-[13.5px] font-semibold">
                <span
                  className={`w-2 h-2 rounded-full ${
                    phase === 'success'
                      ? 'bg-emerald-400'
                      : phase === 'scanned'
                        ? 'bg-amber-300'
                        : phase === 'expired' || phase === 'error'
                          ? 'bg-rose-400'
                          : 'bg-white/50 animate-pulse'
                  }`}
                />
                <span className={phase === 'expired' || phase === 'error' ? 'text-rose-300' : 'text-white/85'}>{qrStatusText}</span>
              </div>

              <div className="mt-5 rounded-[18px] bg-white/[0.06] border border-white/10 px-4 py-3 flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-emerald-300/90 shrink-0 mt-0.5" />
                <div className="text-[12px] leading-relaxed text-white/50">
                  打开 <span className="text-white/80 font-semibold">酷狗概念版 App</span> → 右上角「扫一扫」扫描上方二维码并确认。
                  登录凭证仅保存在本机，用于获取播放地址与同步歌单。
                </div>
              </div>

              <button onClick={createQr} className="chip mt-4 w-full justify-center h-9 text-[13px]">
                <RefreshCw className="w-3.5 h-3.5" />
                刷新二维码
              </button>
            </>
          )}

          {/* ---------------- SMS ---------------- */}
          {tab === 'sms' &&
            (done ? (
              successPanel
            ) : (
              <form onSubmit={handleSmsSubmit} className="flex flex-col flex-1" noValidate>
                <div className="text-[19px] font-extrabold tracking-[-0.02em]">验证码登录</div>
                <div className="text-[12.5px] text-white/45 mt-1">未注册的手机号验证后将自动创建酷狗账号</div>

                <div className="mt-5 flex flex-col gap-3">
                  <div className="form-field">
                    <span className="text-[14px] font-bold text-white/60 shrink-0">+86</span>
                    <span className="w-px h-5 bg-white/15 shrink-0" />
                    <input
                      type="tel"
                      inputMode="numeric"
                      autoComplete="tel"
                      maxLength={11}
                      placeholder="请输入手机号"
                      value={smsMobile}
                      disabled={smsSubmitting}
                      onChange={(e) => {
                        setSmsMobile(e.target.value.replace(/\D/g, '').slice(0, 11));
                        if (smsError) setSmsError('');
                      }}
                    />
                  </div>

                  <div className="form-field pr-2">
                    <input
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      placeholder="请输入验证码"
                      value={smsCode}
                      disabled={smsSubmitting}
                      onChange={(e) => {
                        setSmsCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                        if (smsError) setSmsError('');
                      }}
                    />
                    <button
                      type="button"
                      onClick={handleSendCode}
                      disabled={smsSending || smsCountdown > 0 || smsSubmitting}
                      className={`shrink-0 h-8 px-3.5 rounded-full text-[12.5px] font-bold border transition-all duration-200 ${
                        smsSending || smsCountdown > 0 || smsSubmitting
                          ? 'text-white/35 bg-white/[0.05] border-white/10 cursor-default'
                          : 'text-white bg-white/[0.14] border-white/15 hover:bg-white/[0.22] active:scale-[0.97]'
                      }`}
                    >
                      {smsSending ? '发送中…' : smsCountdown > 0 ? `${smsCountdown}s 后重发` : '获取验证码'}
                    </button>
                  </div>
                </div>

                <div className="mt-2.5 min-h-[20px] px-1">
                  {smsError ? (
                    <div className="flex items-start gap-1.5 text-[12.5px] font-semibold text-rose-300">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-[2px]" />
                      <span>{smsError}</span>
                    </div>
                  ) : smsHint ? (
                    <div className="flex items-start gap-1.5 text-[12.5px] font-semibold text-emerald-300/90">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-[2px]" />
                      <span>{smsHint}</span>
                    </div>
                  ) : null}
                </div>

                <button
                  type="submit"
                  disabled={smsSubmitting}
                  className="btn-accent mt-3 h-11 w-full rounded-[16px] text-[14.5px] font-extrabold flex items-center justify-center gap-2 disabled:opacity-65 disabled:pointer-events-none"
                >
                  {smsSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
                  {smsSubmitting ? '登录中…' : '登录'}
                </button>

                <div className="mt-4 rounded-[18px] bg-white/[0.06] border border-white/10 px-4 py-3 flex items-start gap-2.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-300/90 shrink-0 mt-0.5" />
                  <div className="text-[12px] leading-relaxed text-white/50">
                    验证码将发送到你的手机，请在 5 分钟内完成登录。登录凭证仅保存在本机，用于获取播放地址与同步歌单。
                  </div>
                </div>
              </form>
            ))}

          {/* ---------------- Password ---------------- */}
          {tab === 'pwd' &&
            (done ? (
              successPanel
            ) : (
              <form onSubmit={handlePwdSubmit} className="flex flex-col flex-1" noValidate>
                <div className="text-[19px] font-extrabold tracking-[-0.02em]">账号密码登录</div>
                <div className="text-[12.5px] text-white/45 mt-1">支持酷狗账号的手机号 / 用户名 / 邮箱</div>

                <div className="mt-5 flex flex-col gap-3">
                  <div className="form-field">
                    <User className="w-[18px] h-[18px] text-white/40 shrink-0" />
                    <input
                      type="text"
                      autoComplete="username"
                      placeholder="请输入账号"
                      value={pwdUsername}
                      disabled={pwdSubmitting}
                      onChange={(e) => {
                        setPwdUsername(e.target.value);
                        if (pwdError) setPwdError('');
                      }}
                    />
                  </div>

                  <div className="form-field pr-1.5">
                    <Lock className="w-[18px] h-[18px] text-white/40 shrink-0" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      placeholder="请输入密码"
                      value={pwdPassword}
                      disabled={pwdSubmitting}
                      onChange={(e) => {
                        setPwdPassword(e.target.value);
                        if (pwdError) setPwdError('');
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="icon-btn w-8 h-8 shrink-0"
                      title={showPassword ? '隐藏密码' : '显示密码'}
                      tabIndex={-1}
                    >
                      {showPassword ? <EyeOff className="w-[17px] h-[17px]" /> : <Eye className="w-[17px] h-[17px]" />}
                    </button>
                  </div>
                </div>

                <div className="mt-2.5 min-h-[20px] px-1">
                  {pwdError ? (
                    <div className="flex items-start gap-1.5 text-[12.5px] font-semibold text-rose-300">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-[2px]" />
                      <span>{pwdError}</span>
                    </div>
                  ) : pwdStage ? (
                    <div className="flex items-center gap-1.5 text-[12.5px] font-semibold text-white/65">
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                      <span>{pwdStage}</span>
                    </div>
                  ) : null}
                </div>

                <button
                  type="submit"
                  disabled={pwdSubmitting}
                  className="btn-accent mt-3 h-11 w-full rounded-[16px] text-[14.5px] font-extrabold flex items-center justify-center gap-2 disabled:opacity-65 disabled:pointer-events-none"
                >
                  {pwdSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
                  {pwdSubmitting ? '登录中…' : '登录'}
                </button>

                <div className="mt-4 rounded-[18px] bg-white/[0.06] border border-white/10 px-4 py-3 flex items-start gap-2.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-300/90 shrink-0 mt-0.5" />
                  <div className="text-[12px] leading-relaxed text-white/50">
                    为保障账号安全，账号首次在新设备登录时酷狗可能要求完成一次
                    <span className="text-white/80 font-semibold"> 安全验证</span>
                    （会弹出验证窗口）。若无法完成，请改用验证码或扫码登录。
                  </div>
                </div>
              </form>
            ))}
        </div>
      </div>
    </div>
  );
};
