import {useEffect, useRef, useState} from 'react';
import {providers, providerAddress, type ModelEntry, type Provider} from './ai-providers.js';
import {Select} from './editor.js';

type Billing = 'official' | 'free' | 'discount' | 'multiplier';
export type PublicConfig = {endpoint: string; model: string; hasKey: boolean; source: 'admin' | 'environment' | 'unconfigured'};
type Profile = {id: string; provider: Provider; name: string; workspace: string; endpoint: string; model: string; hasKey: boolean;
  billing: Billing; factor?: number};
export type ServiceSettings = {ai: PublicConfig; activeId: string | null; profiles: Profile[]};
const newProfile = (): Profile => ({id: '', provider: 'openai', name: '', workspace: '', endpoint: '', model: '', hasKey: false, billing: 'official'});
const sourceLabel = {'official-api': '官方目录价格', 'official-reference': '官方公开价参考', unknown: '查询官方计价页'};

export function AiServices({data, onChange, request}: {
  data: ServiceSettings; onChange: (data: ServiceSettings) => void;
  request: <T>(path: string, body?: unknown) => Promise<T>;
}) {
  const [profile, setProfile] = useState(() => data.profiles.find(item => item.id === data.activeId) ?? newProfile());
  const [secret, setSecret] = useState('');
  const [removeKey, setRemoveKey] = useState(false);
  const [models, setModels] = useState<ModelEntry[]>([]);
  const [notice, setNotice] = useState<{text: string; error?: boolean}>();
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const sequence = useRef(0);
  const preset = providers[profile.provider];
  const official = profile.provider !== 'custom';
  const endpoint = official ? providerAddress(profile.provider, profile.workspace) : profile.endpoint;
  const selectedModel = models.find(item => item.id === profile.model);
  const active = data.profiles.find(item => item.id === data.activeId);
  const activeName = active?.name ?? (data.ai.source === 'environment' ? `环境预设 / ${data.ai.model}` : '尚未启用');
  const connection = {id: profile.id || undefined, provider: profile.provider, workspace: profile.workspace, endpoint, key: secret, removeKey};
  const readyForModels = official && !!endpoint && !removeKey && Boolean(secret.trim() || profile.hasKey);
  const readyToSave = !!profile.name.trim() && !!profile.model.trim() && !!endpoint && (!official || Boolean(secret.trim() || profile.hasKey && !removeKey));

  function load(item: Profile) {
    sequence.current++;
    setProfile(item); setSecret(''); setRemoveKey(false); setModels([]); setNotice(undefined); setLoading(false);
  }
  function run(task: () => Promise<void>) {
    setBusy(true); setNotice(undefined);
    void task().catch(error => setNotice({text: error instanceof Error ? error.message : String(error), error: true})).finally(() => setBusy(false));
  }
  async function refreshModels() {
    if (!readyForModels) return;
    const token = ++sequence.current;
    setLoading(true); setNotice(undefined);
    try {
      const result = await request<{models: ModelEntry[]}>('ai/models', connection);
      if (token !== sequence.current) return;
      setModels(result.models);
      if (!result.models.length) setNotice({text: '该密钥的官方目录未返回可用于文本的模型。'});
    } catch (error) {
      if (token === sequence.current) {setModels([]); setNotice({text: error instanceof Error ? error.message : String(error), error: true});}
    } finally {if (token === sequence.current) setLoading(false);}
  }
  useEffect(() => {if (profile.id && profile.hasKey) void refreshModels();}, [profile.id]);

  const submit = (save: boolean) => run(async () => {
    const result = await request<ServiceSettings & {id?: string}>(save ? 'profiles/save' : 'profiles/test', {...connection,
      name: profile.name, model: profile.model, billing: profile.billing, factor: profile.factor});
    if (save) {
      onChange(result);
      const saved = result.profiles.find(item => item.id === result.id);
      if (saved) {setProfile(saved); setSecret(''); setRemoveKey(false);}
    }
    setNotice({text: save ? '连接测试通过，服务已保存。可点击「设为当前服务」启用。' : '连接测试通过。'});
  });
  const action = (type: 'activate' | 'delete') => run(async () => {
    const result = await request<ServiceSettings>(`profiles/${type}`, {id: profile.id});
    onChange(result);
    if (type === 'delete') load(result.profiles.find(item => item.id === result.activeId) ?? newProfile());
    setNotice({text: type === 'delete' ? '服务已删除。' : `当前服务已切换至「${profile.name}」。`});
  });

  return <section className="panel">
    <div className="section-heading"><h1>AI 服务</h1><small>当前使用　{activeName}</small></div>
    <div className="fields"><Select label="已保存的服务" value={profile.id} blank="新建服务" entries={data.profiles.map(item => ({id: item.id,
      label: item.name + (item.id === data.activeId ? '（使用中）' : '')}))} onChange={id => load(data.profiles.find(item => item.id === id) ?? newProfile())}/>
      <label>服务名称<input value={profile.name} maxLength={80} placeholder="例：工作室日常配稿" onChange={e => setProfile({...profile, name: e.target.value})}/></label></div>
    <div className="fields"><Select label="服务商" value={profile.provider} entries={Object.entries(providers).map(([id, info]) => ({id, label: info.name}))}
      onChange={id => {sequence.current++; setLoading(false); setModels([]); setSecret(''); setNotice(undefined);
        setProfile({...profile, provider: id as Provider, workspace: '', endpoint: '', model: '', hasKey: false});}}/>
      {'workspace' in preset && <label>百炼工作空间 ID<input value={profile.workspace} onChange={e => {
        sequence.current++; setLoading(false); setModels([]); setProfile({...profile, workspace: e.target.value, model: ''});
      }}/></label>}</div>
    <label>接口地址<input type="url" value={endpoint} readOnly={official} placeholder={'workspace' in preset ? '填写工作空间后自动补全' : undefined}
      onChange={e => setProfile({...profile, endpoint: e.target.value})}/></label>
    <label>API 密钥<input autoComplete="new-password" type="password" disabled={removeKey} value={secret}
      placeholder={profile.hasKey ? '已设置，同一服务来源可留空保留' : '粘贴在服务商控制台创建的密钥'}
      onChange={e => {sequence.current++; setLoading(false); setSecret(e.target.value); setModels([]);}}/></label>
    <div className="control-row">
      {preset.keys && <a href={preset.keys} target="_blank" rel="noopener noreferrer">前往官方创建密钥</a>}
      {preset.pricing && <a href={preset.pricing} target="_blank" rel="noopener noreferrer">官方计价页</a>}
      {official && <button disabled={!readyForModels || loading || busy} onClick={() => void refreshModels()}>{loading ? '正在获取…' : '获取官方模型'}</button>}
      {!official && profile.hasKey && <label className="check"><input type="checkbox" checked={removeKey} onChange={e => setRemoveKey(e.target.checked)}/>清除已存密钥</label>}
    </div>
    <div className="fields">
      {models.length > 0 && <Select label="官方可选模型" value={selectedModel?.id ?? ''} blank="请选择模型" entries={models.map(item => ({id: item.id,
        label: `${item.label} · ${item.price}`}))} onChange={model => setProfile({...profile, model})}/>}
      <label>模型 ID<input value={profile.model} placeholder="从目录选择或手动输入" onChange={e => setProfile({...profile, model: e.target.value})}/></label>
    </div>
    {selectedModel && <small>{sourceLabel[selectedModel.source]}　{selectedModel.price}</small>}
    <div className="fields"><Select label="账户费用备注" value={profile.billing} entries={[
      {id: 'official', label: '按官方或账户报价'}, {id: 'free', label: '免费额度'}, {id: 'discount', label: '折扣'}, {id: 'multiplier', label: '自定义倍率'},
    ]} onChange={billing => setProfile({...profile, billing: billing as Billing, factor: undefined})}/>
      {(profile.billing === 'discount' || profile.billing === 'multiplier') && <label>账户倍率<input type="number" min="0.01" max="100" step="0.01"
        placeholder={profile.billing === 'discount' ? '例：0.8' : '例：1.1'} value={profile.factor ?? ''}
        onChange={e => setProfile({...profile, factor: e.target.value ? Number(e.target.value) : undefined})}/></label>}</div>
    <small>账户备注由管理员维护。实际费用以服务商账单为准，连接测试可能产生一次少量调用费用。</small>
    {notice && <div role={notice.error ? 'alert' : 'status'} className={`notice${notice.error ? ' error' : ''}`}>{notice.text}</div>}
    <div className="control-row">
      <button disabled={busy || !readyToSave} onClick={() => submit(false)}>测试连接</button>
      <button disabled={busy || !readyToSave} onClick={() => submit(true)}>测试并保存</button>
      <button className="primary" disabled={busy || !profile.id || profile.id === data.activeId} onClick={() => action('activate')}>设为当前服务</button>
      <button disabled={busy || !profile.id || profile.id === data.activeId} onClick={() => {
        if (window.confirm(`删除服务「${profile.name}」？`)) action('delete');
      }}>删除服务</button>
      {busy && <small role="status">正在处理…</small>}
    </div>
    <small>启用时会测试已保存的配置。修改当前服务并保存后，新设置立即生效。</small>
  </section>;
}
