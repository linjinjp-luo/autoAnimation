import {useEffect, useState, type FormEvent} from 'react';
import {createRoot} from 'react-dom/client';
import type {Catalog} from './ai.js';
import {Select} from './editor.js';
import {AiServices, type ServiceSettings} from './admin-ai.js';

type Settings = ServiceSettings & {catalog: Catalog};

class HttpError extends Error {
  constructor(readonly status: number, message: string) {super(message);}
}

async function api<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(`/ops/api/${path}`, body === undefined ? undefined : {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok) throw new HttpError(response.status, result.error ?? `HTTP ${response.status}`);
  return result as T;
}

function Admin() {
  const [settings, setSettings] = useState<Settings>();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{text: string; error?: boolean}>();
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState<'login' | 'setup' | 'reset' | 'change'>('login');
  const [credential, setCredential] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [label, setLabel] = useState('');
  const [voice, setVoice] = useState('');
  const [file, setFile] = useState<File>();
  const [uploadCount, setUploadCount] = useState(0);

  function load(data: Settings) {
    setSettings(data);
  }
  function run(task: () => Promise<void>, keepForm = false) {
    setBusy(true); setNotice(undefined);
    void task().catch(error => {
      if (!keepForm && settings && error instanceof HttpError && error.status === 401) {setSettings(undefined); setMode('login');}
      setNotice({text: error instanceof Error ? error.message : String(error), error: true});
    }).finally(() => setBusy(false));
  }
  useEffect(() => {
    void api<{initialized: boolean}>('account').then(account => {
      if (!account.initialized) {setMode('setup'); return;}
      return api<Settings>('settings').then(load);
    }).catch(error => {
      if (!(error instanceof HttpError && error.status === 401)) setNotice({text: '运营管理暂时无法连接。', error: true});
    }).finally(() => setLoading(false));
  }, []);

  function accountMode(next: typeof mode) {
    setMode(next); setCredential(''); setPassword(''); setNewPassword(''); setConfirmation(''); setNotice(undefined);
  }

  function updatePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (newPassword !== confirmation) {setNotice({text: '两次输入的新密码不一致。', error: true}); return;}
    run(async () => {
      const result = await api<{recoveryCode: string}>(mode === 'change' ? 'password' : mode,
        mode === 'change' ? {currentPassword: credential, password: newPassword} : {code: credential, password: newPassword});
      setSettings(undefined); accountMode('login'); setRecoveryCode(result.recoveryCode);
    }, true);
  }

  function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    run(async () => {
      await api('login', {password}); setPassword('');
      load(await api<Settings>('settings'));
    });
  }

  return <>
    <header className="topbar"><div className="brand"><span className="brand-mark">管</span>日语动画 · 运营管理</div>
      {settings && <div className="control-row">
        <button disabled={busy} onClick={() => accountMode(mode === 'change' ? 'login' : 'change')}>{mode === 'change' ? '返回运营管理' : '修改密码'}</button>
        <button disabled={busy} onClick={() => run(async () => {await api('logout', {}); setSettings(undefined); accountMode('login');})}>退出登录</button>
      </div>}</header>
    <main className="admin-main">
      {notice && <div role={notice.error ? 'alert' : 'status'} className={`notice ${notice.error ? 'error' : ''}`}>{notice.text}</div>}
      {loading ? <section className="panel">正在验证会话</section> : recoveryCode ?
        <section className="panel admin-login">
          <h1>保存恢复码</h1>
          <p>此码只显示一次，用于忘记密码时重置。请保存在密码管理器或其他安全位置。</p>
          <label>恢复码<input readOnly value={recoveryCode} onFocus={e => e.target.select()}/></label>
          <div className="control-row">
            <button onClick={() => run(async () => {await navigator.clipboard.writeText(recoveryCode); setNotice({text: '恢复码已复制。'});})}>复制恢复码</button>
            <button className="primary" onClick={() => {setRecoveryCode(''); setNotice(undefined);}}>已保存，去登录</button>
          </div>
        </section> : mode !== 'login' ?
        <form className="panel admin-login" onSubmit={updatePassword}>
          <h1>{mode === 'setup' ? '首次设置管理员密码' : mode === 'reset' ? '重置管理员密码' : '修改管理员密码'}</h1>
          {mode === 'setup' && <p>从工作台主机读取一次性初始化码文件 <code>setup-code.txt</code>。文件的位置见启动日志。</p>}
          <label>{mode === 'setup' ? '初始化码' : mode === 'reset' ? '恢复码' : '当前密码'}
            <input type="password" autoComplete={mode === 'change' ? 'current-password' : 'off'} required value={credential} onChange={e => setCredential(e.target.value)}/></label>
          <label>新密码<input type="password" autoComplete="new-password" minLength={12} maxLength={512} required value={newPassword} onChange={e => setNewPassword(e.target.value)}/></label>
          <label>确认新密码<input type="password" autoComplete="new-password" minLength={12} maxLength={512} required value={confirmation} onChange={e => setConfirmation(e.target.value)}/></label>
          <div className="control-row"><button className="primary" disabled={busy}>{mode === 'setup' ? '设置密码' : '保存新密码'}</button>
            {mode !== 'setup' && <button type="button" disabled={busy} onClick={() => accountMode('login')}>取消</button>}</div>
        </form> : !settings ?
        <form className="panel admin-login" onSubmit={login}>
          <h1>管理员登录</h1>
          <label>管理员口令<input type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)}/></label>
          <div className="control-row"><button className="primary" disabled={busy || !password}>登录</button>
            <button type="button" onClick={() => accountMode('reset')}>忘记密码</button></div>
        </form> : <div className="admin-panels">
          <AiServices data={settings} onChange={services => setSettings(previous => previous && {...previous, ...services})} request={api}/>
          <section className="panel">
            <h2>共享角色素材</h2>
            <div className="fields"><label>角色名称<input value={label} onChange={e => setLabel(e.target.value)}/></label>
              <Select label="默认声线" value={voice} blank="请选择" entries={settings.catalog.voices} onChange={setVoice}/></div>
            <label>角色 PNG<input key={uploadCount} type="file" accept="image/png" onChange={e => setFile(e.target.files?.[0])}/></label>
            <div className="control-row"><button disabled={busy || !label.trim() || !voice || !file} onClick={() => run(async () => {
              const bytes = new Uint8Array(await file!.arrayBuffer());
              if (bytes.length > 4_000_000) throw new Error('PNG 最大 4 MB。');
              let binary = ''; for (const byte of bytes) binary += String.fromCharCode(byte);
              const result = await api<{catalog: Catalog}>('portraits', {label, voice, png: btoa(binary)});
              setSettings({...settings, catalog: result.catalog}); setLabel(''); setFile(undefined); setUploadCount(n => n + 1);
              setNotice({text: '角色已加入共享素材。创作页刷新后可以选择。'});
            })}>注册共享角色</button><small>当前 {settings.catalog.characters.length} 个角色素材</small></div>
          </section>
        </div>}
    </main>
  </>;
}

createRoot(document.getElementById('root')!).render(<Admin/>);
