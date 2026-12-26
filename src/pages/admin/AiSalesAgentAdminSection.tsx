import React, { useEffect, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Save,
  PlugZap,
  MessageCircle,
  BarChart3,
  Settings,
  FlaskConical,
  ScrollText,
  Pause,
  Play,
  Send,
  ExternalLink,
  ImagePlus,
  MapPin,
  Quote,
  Sparkles,
  PackageSearch,
  Plus,
  Trash2,
  BookOpen,
} from 'lucide-react';

const PROVIDER_DEFAULTS: Record<string, { label: string; model: string; base_url: string }> = {
  openrouter: { label: 'OpenRouter', model: 'nvidia/nemotron-3.5-super-vl:free', base_url: 'https://openrouter.ai/api/v1' },
  requesty: { label: 'Requesty', model: 'openai/gpt-4o-mini', base_url: 'https://router.requesty.ai/v1' },
  gemini: { label: 'Google Gemini', model: 'gemini-2.5-flash', base_url: 'https://generativelanguage.googleapis.com/v1beta/openai' },
  groq: { label: 'Groq LLM', model: 'llama-3.3-70b-versatile', base_url: 'https://api.groq.com/openai/v1' },
  custom: { label: 'Custom OpenAI-Compatible', model: '', base_url: '' },
};

type SubTab = 'overview' | 'settings' | 'rag' | 'inbox' | 'simulator' | 'logs';

const STAGE_LABELS: Record<string, { label: string; cls: string }> = {
  new: { label: 'جديد', cls: 'bg-slate-100 text-slate-700' },
  discovering: { label: 'استكشاف', cls: 'bg-blue-50 text-blue-700' },
  quoting: { label: 'عرض أسعار', cls: 'bg-indigo-50 text-indigo-700' },
  negotiating: { label: 'تفاوض', cls: 'bg-amber-50 text-amber-800' },
  cart_sent: { label: 'تم إرسال السلة', cls: 'bg-emerald-50 text-emerald-700' },
  ordered: { label: 'تم الطلب', cls: 'bg-green-100 text-green-800' },
  handoff: { label: 'تحويل لبشري', cls: 'bg-rose-50 text-rose-700' },
  paused: { label: 'متوقف', cls: 'bg-slate-200 text-slate-700' },
};

async function apiCall(action: string, opts?: { method?: 'GET' | 'POST'; body?: any; query?: Record<string, string> }) {
  const qs = new URLSearchParams({ action, ...(opts?.query || {}) });
  const res = await fetch(`/api/whatsapp-ai?${qs.toString()}`, {
    method: opts?.method || 'GET',
    credentials: 'include',
    headers: opts?.method === 'POST' ? { 'Content-Type': 'application/json' } : undefined,
    body: opts?.method === 'POST' ? JSON.stringify(opts.body || {}) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
  return data;
}

export const AiSalesAgentAdminSection: React.FC = () => {
  const [subTab, setSubTab] = useState<SubTab>('overview');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null);

  const [config, setConfig] = useState<any>({});
  const [savedConfig, setSavedConfig] = useState<any>({});
  const [savingQuick, setSavingQuick] = useState(false);
  const [secretInputs, setSecretInputs] = useState({
    openrouter_api_key: '',
    langsmith_api_key: '',
    tavily_api_key: '',
    groq_api_key: '',
    webhook_secret: '',
    override_crm_password: '',
  });
  const [webhookUrl, setWebhookUrl] = useState('');
  const [crmConfigured, setCrmConfigured] = useState(false);
  const [testResults, setTestResults] = useState<any>(null);
  const [analytics, setAnalytics] = useState<any>(null);

  // Inbox state
  const [conversations, setConversations] = useState<any[]>([]);
  const [selectedConvId, setSelectedConvId] = useState<string | null>(null);
  const [selectedConv, setSelectedConv] = useState<any>(null);
  const [convMessages, setConvMessages] = useState<any[]>([]);
  const [manualText, setManualText] = useState('');

  // Logs & Stock Requests
  const [runs, setRuns] = useState<any[]>([]);
  const [stockRequests, setStockRequests] = useState<any[]>([]);

  // RAG Knowledge Base
  const [ragStats, setRagStats] = useState<any[]>([]);
  const [ragChunks, setRagChunks] = useState<any[]>([]);
  const [ragEmbReady, setRagEmbReady] = useState(false);
  const [ragTitle, setRagTitle] = useState('');
  const [ragSource, setRagSource] = useState('');
  const [ragTags, setRagTags] = useState('');
  const [ragContent, setRagContent] = useState('');
  const [ragCollection, setRagCollection] = useState<'custom_knowledge' | 'sales_playbook'>('sales_playbook');

  // Simulator
  const [simSession] = useState('admin-playground');
  const [simMessages, setSimMessages] = useState<any[]>([]);
  const [simText, setSimText] = useState('');
  const [simQuotedText, setSimQuotedText] = useState('');
  const [simLocation, setSimLocation] = useState('');
  const [simBatchExtra, setSimBatchExtra] = useState('');
  const [simImageB64, setSimImageB64] = useState<string | null>(null);
  const [simImageMime, setSimImageMime] = useState<string>('image/jpeg');
  const [simLastRun, setSimLastRun] = useState<any>(null);

  const loadCore = async () => {
    setLoading(true);
    try {
      const [cfgRes, anRes] = await Promise.all([
        apiCall('getConfig'),
        apiCall('getAnalytics'),
      ]);
      const loadedCfg = cfgRes.config || {};
      setConfig(loadedCfg);
      setSavedConfig(loadedCfg);
      setWebhookUrl(cfgRes.webhook_url || '');
      setCrmConfigured(Boolean(cfgRes.crm_configured));
      setAnalytics(anRes.analytics || null);
    } catch (e: any) {
      setBanner({ ok: false, text: e?.message || 'تعذر تحميل إعدادات مساعد المبيعات.' });
    } finally {
      setLoading(false);
    }
  };

  const loadInbox = async () => {
    try {
      const res = await apiCall('listConversations');
      setConversations(res.conversations || []);
    } catch {}
  };

  const openConversation = async (id: string) => {
    setSelectedConvId(id);
    try {
      const res = await apiCall('getConversation', { query: { id } });
      setSelectedConv(res.conversation || null);
      setConvMessages(res.messages || []);
    } catch {}
  };

  const loadLogs = async () => {
    try {
      const [rRes, sRes] = await Promise.all([
        apiCall('listRuns'),
        apiCall('listStockRequests'),
      ]);
      setRuns(rRes.runs || []);
      setStockRequests(sRes.requests || []);
    } catch {}
  };

  const loadRag = async () => {
    try {
      const res = await apiCall('getRagStats');
      setRagStats(res.stats || []);
      setRagChunks(res.chunks || []);
      setRagEmbReady(Boolean(res.embeddings_key_ready));
    } catch {}
  };

  const handleSyncRag = async () => {
    setBusy(true);
    setBanner(null);
    try {
      const res = await apiCall('syncRag', { method: 'POST', body: { maxEmbeds: 120 } });
      setRagStats(res.stats || []);
      await loadRag();
      const r = res.result || {};
      setBanner({
        ok: true,
        text: `تمت مزامنة الـ RAG ✅ (${r.playbooks_synced ?? 0} كتاب مبيعات، ${r.products_total ?? 0} منتج حي، تغيّر ${r.products_changed ?? 0} منتج، ${r.embeddings_ready ? 'Vector + Trigram' : 'Trigram الآن — أضف Gemini Key للـ Vector'})`,
      });
    } catch (e: any) {
      setBanner({ ok: false, text: e?.message || 'فشل تحديث RAG.' });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveRagChunk = async () => {
    if (!ragTitle.trim() || !ragContent.trim()) return;
    setBusy(true);
    setBanner(null);
    try {
      await apiCall('saveRagCustom', {
        method: 'POST',
        body: { title: ragTitle.trim(), source_book: ragSource.trim() || 'إدارة جو ستور', tags: ragTags, content: ragContent.trim(), collection: ragCollection },
      });
      setRagTitle('');
      setRagSource('');
      setRagTags('');
      setRagContent('');
      await loadRag();
      setBanner({ ok: true, text: 'تمت إضافة المعلومة/القاعدة في RAG بنجاح ✅' });
    } catch (e: any) {
      setBanner({ ok: false, text: e?.message || 'فشل الحفظ.' });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteRagChunk = async (id: string) => {
    await apiCall('deleteRagCustom', { method: 'POST', body: { id } }).catch(() => {});
    await loadRag();
  };

  useEffect(() => {
    void loadCore();
  }, []);

  useEffect(() => {
    if (subTab === 'inbox') void loadInbox();
    if (subTab === 'logs') void loadLogs();
    if (subTab === 'rag') void loadRag();
  }, [subTab]);

  const handleSaveConfig = async () => {
    setBusy(true);
    setBanner(null);
    try {
      const payload: Record<string, any> = { ...config };
      for (const [k, v] of Object.entries(secretInputs)) {
        if (v.trim()) payload[k] = v.trim();
      }
      if (typeof payload.openrouter_fallback_models === 'string') {
        payload.openrouter_fallback_models = payload.openrouter_fallback_models.split(/[\n,]+/).map((s: string) => s.trim()).filter(Boolean);
      }
      if (typeof payload.sandbox_numbers === 'string') {
        payload.sandbox_numbers = payload.sandbox_numbers.split(/[\n,;]+/).map((s: string) => s.trim()).filter(Boolean);
      }
      if (typeof payload.keyword_triggers === 'string') {
        payload.keyword_triggers = payload.keyword_triggers.split(/[\n,]+/).map((s: string) => s.trim()).filter(Boolean);
      }
      if (typeof payload.ignore_topics === 'string') {
        payload.ignore_topics = payload.ignore_topics.split(/[\n,]+/).map((s: string) => s.trim()).filter(Boolean);
      }
      if (typeof payload.admin_handoff_numbers === 'string') {
        payload.admin_handoff_numbers = payload.admin_handoff_numbers.split(/[\n,;]+/).map((s: string) => s.trim()).filter(Boolean);
      }
      if (typeof payload.allowed_coupon_codes === 'string') {
        payload.allowed_coupon_codes = payload.allowed_coupon_codes.split(/[\n,;]+/).map((s: string) => s.trim().toUpperCase()).filter(Boolean);
      }
      const res = await apiCall('saveConfig', { method: 'POST', body: { config: payload } });
      const nextSaved = res.config || {};
      setConfig(nextSaved);
      setSavedConfig(nextSaved);
      setWebhookUrl(res.webhook_url || webhookUrl);
      setSecretInputs({
        openrouter_api_key: '',
        langsmith_api_key: '',
        tavily_api_key: '',
        groq_api_key: '',
        webhook_secret: '',
        override_crm_password: '',
      });
      setBanner({ ok: true, text: 'تم حفظ إعدادات مساعد المبيعات الذكي بنجاح ✅' });
    } catch (e: any) {
      setBanner({ ok: false, text: e?.message || 'فشل الحفظ.' });
    } finally {
      setBusy(false);
    }
  };

  const handleSyncWebhook = async () => {
    setBusy(true);
    setBanner(null);
    try {
      const res = await apiCall('syncWebhookToCrm', { method: 'POST' });
      setBanner({ ok: true, text: res.message || 'تم ربط Webhook بنجاح!' });
      await loadCore();
    } catch (e: any) {
      setBanner({ ok: false, text: e?.message || 'فشل ربط Webhook.' });
    } finally {
      setBusy(false);
    }
  };

  const handleTestAll = async () => {
    setBusy(true);
    setBanner(null);
    try {
      const res = await apiCall('testConnections', { method: 'POST' });
      setTestResults(res.results || null);
      setBanner({ ok: true, text: 'تم فحص الاتصال بكل الخدمات — راجع النتائج بالأسفل.' });
    } catch (e: any) {
      setBanner({ ok: false, text: e?.message || 'فشل اختبار الاتصال.' });
    } finally {
      setBusy(false);
    }
  };

  const handleTogglePause = async (id: string, paused: boolean) => {
    try {
      await apiCall('toggleConversationPause', { method: 'POST', body: { id, paused } });
      await loadInbox();
      if (selectedConvId === id) await openConversation(id);
    } catch (e: any) {
      setBanner({ ok: false, text: e?.message });
    }
  };

  const handleSendManual = async () => {
    if (!selectedConvId || !manualText.trim()) return;
    setBusy(true);
    try {
      await apiCall('sendManualReply', { method: 'POST', body: { id: selectedConvId, text: manualText.trim() } });
      setManualText('');
      await openConversation(selectedConvId);
    } catch (e: any) {
      setBanner({ ok: false, text: e?.message });
    } finally {
      setBusy(false);
    }
  };

  const handleSimImage = (file?: File | null) => {
    if (!file) {
      setSimImageB64(null);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result || '');
      const comma = res.indexOf(',');
      setSimImageB64(comma > 0 ? res.slice(comma + 1) : res);
      setSimImageMime(file.type || 'image/jpeg');
    };
    reader.readAsDataURL(file);
  };

  const handleRunSimulator = async () => {
    if (!simText.trim() && !simImageB64 && !simLocation.trim()) return;
    setBusy(true);
    setBanner(null);
    const msgs: any[] = [
      {
        text: simText.trim(),
        ...(simQuotedText.trim() ? { quotedText: simQuotedText.trim() } : {}),
        ...(simLocation.trim() ? { locationText: simLocation.trim() } : {}),
        ...(simImageB64 ? { imageBase64: simImageB64, mimeType: simImageMime } : {}),
      },
    ];
    if (simBatchExtra.trim()) {
      msgs.push({ text: simBatchExtra.trim() });
    }
    setSimMessages(prev => [
      ...prev,
      ...msgs.map(m => ({ role: 'user', text: m.text || (m.locationText ? `📍 ${m.locationText}` : '📷 [صورة]'), quoted: m.quotedText })),
    ]);
    try {
      const res = await apiCall('simulateChat', {
        method: 'POST',
        body: { sessionId: simSession, messages: msgs },
      });
      const result = res.result;
      setSimLastRun(result);
      if (result?.replies?.length) {
        setSimMessages(prev => [
          ...prev,
          ...result.replies.map((r: any) => ({ role: 'assistant', text: r.text, quotedId: r.replyToMessageId })),
        ]);
      } else if (result?.error) {
        setSimMessages(prev => [...prev, { role: 'error', text: result.error }]);
      }
      setSimText('');
      setSimBatchExtra('');
      setSimQuotedText('');
      setSimLocation('');
      setSimImageB64(null);
    } catch (e: any) {
      setBanner({ ok: false, text: e?.message || 'فشل تشغيل الاختبار.' });
    } finally {
      setBusy(false);
    }
  };

  const handleResetSim = async () => {
    await apiCall('simulateChat', { method: 'POST', body: { sessionId: simSession, reset: true } }).catch(() => {});
    setSimMessages([]);
    setSimLastRun(null);
  };

  const handleUpdateStockReq = async (id: string, status: string) => {
    await apiCall('updateStockRequest', { method: 'POST', body: { id, status } }).catch(() => {});
    await loadLogs();
  };

  const addLlmProvider = (provider: 'openrouter' | 'requesty' | 'gemini' | 'groq' | 'custom') => {
    const existing = Array.isArray(config.llm_providers) ? config.llm_providers : [];
    const preset = PROVIDER_DEFAULTS[provider];
    const nextEntry = {
      id: `prov-${provider}-${Date.now().toString(36)}`,
      provider,
      label: `${preset.label} #${existing.filter((p: any) => p.provider === provider).length + 1}`,
      base_url: preset.base_url,
      model: preset.model,
      api_key: '',
      has_api_key: false,
      enabled: true,
      supports_vision: provider !== 'groq',
      supports_tools: true,
      priority: existing.length + 1,
    };
    setConfig({ ...config, llm_providers: [...existing, nextEntry] });
  };

  const updateLlmProvider = (id: string, patch: Record<string, any>) => {
    const list = Array.isArray(config.llm_providers) ? config.llm_providers : [];
    setConfig({
      ...config,
      llm_providers: list.map((p: any) => (p.id === id ? { ...p, ...patch } : p)),
    });
  };

  const removeLlmProvider = (id: string) => {
    const list = Array.isArray(config.llm_providers) ? config.llm_providers : [];
    setConfig({
      ...config,
      llm_providers: list.filter((p: any) => p.id !== id),
    });
  };

  const handleQuickPatch = async (patch: Record<string, any>, successMessage: string) => {
    setSavingQuick(true);
    setBanner(null);
    const prevSnapshot = { ...config };
    setConfig((c: any) => ({ ...c, ...patch }));
    try {
      const res = await apiCall('saveConfig', { method: 'POST', body: { config: patch } });
      const serverCfg = res.config || {};
      setSavedConfig(serverCfg);
      // Sync patched fields from server while preserving any other unsaved form edits
      setConfig((c: any) => {
        const next = { ...c };
        for (const k of Object.keys(patch)) {
          if (serverCfg[k] !== undefined) next[k] = serverCfg[k];
        }
        return next;
      });
      setWebhookUrl(res.webhook_url || webhookUrl);
      setBanner({ ok: true, text: successMessage });
    } catch (e: any) {
      setConfig(prevSnapshot);
      setBanner({ ok: false, text: e?.message || 'فشل حفظ التغيير على السيرفر.' });
    } finally {
      setSavingQuick(false);
    }
  };

  const isSettingsDirty =
    JSON.stringify(config) !== JSON.stringify(savedConfig) ||
    Object.values(secretInputs).some(v => v.trim().length > 0);

  const listToText = (val: any) => (Array.isArray(val) ? val.join('\n') : String(val || ''));
  const ready = savedConfig?.secrets_ready || config?.secrets_ready || {};

  if (loading) {
    return <div className="p-10 text-center text-sm text-slate-500">جاري تحميل مركز مساعد المبيعات الذكي...</div>;
  }

  return (
    <div className="space-y-6 font-cairo">
      {/* Header Banner */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center">
            <Bot className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-lg font-black text-slate-900">مساعد المبيعات الذكي على واتساب (AI Sales Agent)</h2>
            <p className="text-xs text-slate-500">
              متصل مباشرة بقاعدة البيانات الحية، OpenRouter، LangSmith، Tavily، وGroq Whisper
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className={`px-3 py-1 rounded-full text-xs font-bold ${savedConfig.enabled && savedConfig.mode !== 'disabled' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-700'}`}>
            {savedConfig.enabled && savedConfig.mode !== 'disabled' ? `نشط — ${savedConfig.mode === 'live_all' ? 'يرد على الجميع' : savedConfig.mode === 'sandbox_whitelist' ? 'وضع الاختبار' : 'كلمات تفعيل'}` : 'متوقف (محفوظ)'}
          </span>
          <button
            onClick={handleSyncWebhook}
            disabled={busy}
            className="flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold hover:bg-slate-800 disabled:opacity-60"
          >
            <PlugZap className="w-4 h-4" />
            ربط وتفعيل Webhook على WhatsApp Pro
          </button>
          <button
            onClick={() => void loadCore()}
            className="p-2 rounded-xl border border-slate-200 hover:bg-slate-50"
            title="تحديث"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {banner && (
        <div className={`flex items-center gap-2 px-4 py-3 rounded-xl text-sm font-bold border ${banner.ok ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-rose-50 border-rose-200 text-rose-800'}`}>
          {banner.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
          <span>{banner.text}</span>
        </div>
      )}

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-2 bg-white border border-slate-200 p-2 rounded-2xl">
        {[
          { id: 'overview', label: 'نظرة عامة والإحصائيات', Icon: BarChart3 },
          { id: 'settings', label: 'الإعدادات والمفاتيح', Icon: Settings },
          { id: 'rag', label: 'الـ RAG وكتب المبيعات', Icon: BookOpen },
          { id: 'inbox', label: 'صندوق المحادثات الحي', Icon: MessageCircle },
          { id: 'simulator', label: 'ساحة الاختبار (Simulator)', Icon: FlaskConical },
          { id: 'logs', label: 'اللوجز وطلبات التوفر', Icon: ScrollText },
        ].map(({ id, label, Icon }) => (
          <button
            key={id}
            onClick={() => setSubTab(id as SubTab)}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition ${subTab === id ? 'bg-amber-500 text-slate-950 shadow-sm' : 'text-slate-600 hover:bg-slate-100'}`}
          >
            <Icon className="w-4 h-4" />
            {label}
          </button>
        ))}
      </div>

      {/* === TAB 1: OVERVIEW === */}
      {subTab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { label: 'محادثات واتساب', val: analytics?.conversations?.whatsapp_conversations ?? 0, sub: `متوقفة: ${analytics?.conversations?.paused_conversations ?? 0}` },
              { label: 'سلات جهزها الإجنت', val: analytics?.carts?.total_cart_links ?? 0, sub: `اتفتحت: ${analytics?.carts?.opened_cart_links ?? 0}` },
              { label: 'تحويل لفريق المبيعات', val: analytics?.conversations?.handoff_conversations ?? 0, sub: 'شكاوى / إيصالات / بشري' },
              { label: 'استهلاك التوكنز (30 يوم)', val: Number(analytics?.runs_30d?.total_tokens ?? 0).toLocaleString(), sub: `متوسط الرد: ${analytics?.runs_30d?.avg_latency_ms ?? 0}ms` },
            ].map(card => (
              <div key={card.label} className="bg-white border border-slate-200 rounded-2xl p-4">
                <p className="text-xs text-slate-500 font-bold">{card.label}</p>
                <p className="text-2xl font-black text-slate-900 mt-1">{card.val}</p>
                <p className="text-[11px] text-slate-500 mt-1">{card.sub}</p>
              </div>
            ))}
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="font-black text-slate-900">حالة ربط الخدمات الخارجية</h3>
              <button
                onClick={handleTestAll}
                disabled={busy}
                className="flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold hover:bg-slate-50 disabled:opacity-50"
              >
                <Sparkles className="w-4 h-4 text-amber-600" />
                اختبار الاتصال بكل الخدمات الآن
              </button>
            </div>
            <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3">
              {[
                { key: 'openrouter', label: 'LLM Pool / OpenRouter', ok: ready.llm_pool || ready.openrouter },
                { key: 'langsmith', label: 'LangSmith (Logs & Cost)', ok: ready.langsmith },
                { key: 'tavily', label: 'Tavily (بحث المواصفات)', ok: ready.tavily },
                { key: 'groq', label: 'Groq Whisper (الفويسات)', ok: ready.groq },
                { key: 'webhook', label: 'CRM Webhook', ok: ready.webhook && crmConfigured },
              ].map(s => (
                <div key={s.key} className={`p-3 rounded-xl border text-xs ${s.ok ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-amber-50 border-amber-200 text-amber-800'}`}>
                  <p className="font-bold">{s.label}</p>
                  <p className="mt-1">{s.ok ? 'جاهز ✅' : 'ينتظر المفتاح / الربط'}</p>
                  {testResults?.[s.key] && (
                    <p className={`mt-1 text-[11px] font-bold ${testResults[s.key].ok ? 'text-emerald-700' : 'text-rose-700'}`}>
                      {testResults[s.key].message}
                    </p>
                  )}
                </div>
              ))}
            </div>
            {Array.isArray(testResults?.llm_pool) && testResults.llm_pool.length > 0 && (
              <div className="border-t pt-3 space-y-1.5">
                <p className="text-xs font-bold text-slate-700">نتائج اختبار مزودي الـ LLM في المصفوفة:</p>
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {testResults.llm_pool.map((pr: any) => (
                    <div key={pr.id} className={`p-2 rounded-lg border text-[11px] ${pr.ok ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-rose-50 border-rose-200 text-rose-800'}`}>
                      <span className="font-bold">{pr.label}</span> <code dir="ltr">({pr.model})</code> — {pr.message}
                    </div>
                  ))}
                </div>
              </div>
            )}
            <div className="text-xs text-slate-600 bg-slate-50 rounded-xl p-3 border border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <span>رابط الـ Webhook المشفر الخاص بالإجنت:</span>
              <code className="bg-white px-2.5 py-1 rounded-lg border text-[11px] break-all" dir="ltr">{webhookUrl}</code>
            </div>
          </div>
        </div>
      )}

      {/* === TAB 2: SETTINGS === */}
      {subTab === 'settings' && (
        <div className="space-y-6">
          <div className={`sticky top-2 z-20 rounded-2xl px-4 py-3 border shadow-sm flex flex-wrap items-center justify-between gap-3 transition ${isSettingsDirty ? 'bg-amber-50 border-amber-300' : 'bg-white/95 backdrop-blur border-slate-200'}`}>
            <div className="text-xs font-bold text-slate-700">
              {savingQuick
                ? 'جاري حفظ الحالة على السيرفر...'
                : isSettingsDirty
                  ? 'عندك تعديلات غير محفوظة — اضغط "حفظ كل الإعدادات" لتطبيقها على قاعدة البيانات.'
                  : 'كل الإعدادات محفوظة ومتزامنة مع قاعدة البيانات ✅ (زر التفعيل ووضع التشغيل بيتحفظوا فوراً)'}
            </div>
            <button
              onClick={handleSaveConfig}
              disabled={busy || savingQuick}
              className={`flex items-center gap-2 px-5 py-2 rounded-xl font-black text-xs transition disabled:opacity-60 ${isSettingsDirty ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 shadow-sm' : 'bg-slate-900 hover:bg-slate-800 text-white'}`}
            >
              <Save className="w-4 h-4" />
              {busy ? 'جاري الحفظ...' : 'حفظ كل الإعدادات'}
            </button>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            <h3 className="font-black text-slate-900">التشغيل ووضع الرد</h3>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <label className="flex items-center gap-3 p-3 border rounded-xl cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(config.enabled)}
                  disabled={savingQuick || busy}
                  onChange={e => {
                    const nextVal = e.target.checked;
                    void handleQuickPatch(
                      { enabled: nextVal },
                      nextVal ? 'تم تفعيل مساعد المبيعات الذكي وحفظه ✅' : 'تم إيقاف مساعد المبيعات الذكي وحفظه ✅'
                    );
                  }}
                  className="w-4 h-4 accent-amber-500"
                />
                <span className="text-sm font-bold">
                  تفعيل مساعد المبيعات الذكي
                  <span className="block text-[11px] font-normal text-slate-500">يُحفظ فوراً عند الضغط</span>
                </span>
              </label>

              <label className="block text-xs font-bold text-slate-700">
                وضع التشغيل (يُحفظ فوراً)
                <select
                  value={config.mode || 'live_all'}
                  disabled={savingQuick || busy}
                  onChange={e => {
                    const nextMode = e.target.value;
                    void handleQuickPatch(
                      { mode: nextMode },
                      'تم تحديث وضع التشغيل وحفظه فوراً ✅'
                    );
                  }}
                  className="mt-1 w-full border border-slate-300 rounded-xl p-2.5 text-sm bg-white"
                >
                  <option value="live_all">رد على الكل فوراً (Live)</option>
                  <option value="sandbox_whitelist">أرقام اختبار فقط (Sandbox)</option>
                  <option value="keyword_trigger">تفعيل بكلمات محددة فقط</option>
                  <option value="disabled">متوقف مؤقتاً</option>
                </select>
              </label>

              <label className="block text-xs font-bold text-slate-700">
                رابط الموقع العام
                <input
                  dir="ltr"
                  value={config.store_public_url || ''}
                  onChange={e => setConfig({ ...config, store_public_url: e.target.value })}
                  className="mt-1 w-full border border-slate-300 rounded-xl p-2.5 text-sm"
                />
              </label>

              <label className="block text-xs font-bold text-slate-700">
                أرقام تنبيه الإدارة (تحويل لبشري / إيصالات)
                <input
                  dir="ltr"
                  value={listToText(config.admin_handoff_numbers).replace(/\n/g, ', ')}
                  onChange={e => setConfig({ ...config, admin_handoff_numbers: e.target.value })}
                  className="mt-1 w-full border border-slate-300 rounded-xl p-2.5 text-sm"
                  placeholder="201554826209"
                />
              </label>

              <label className="block text-xs font-bold text-slate-700">
                نافذة تجميع الرسائل المتتالية (Debounce بالثواني)
                <input
                  type="number"
                  min={0}
                  max={5}
                  value={config.debounce_seconds ?? 2}
                  onChange={e => setConfig({ ...config, debounce_seconds: Number(e.target.value) })}
                  className="mt-1 w-full border border-slate-300 rounded-xl p-2.5 text-sm"
                />
              </label>

              <label className="block text-xs font-bold text-slate-700">
                مدة إيقاف البوت بعد رد موظف بشري (بالدقائق)
                <input
                  type="number"
                  min={5}
                  max={1440}
                  value={config.human_pause_minutes ?? 30}
                  onChange={e => setConfig({ ...config, human_pause_minutes: Number(e.target.value) })}
                  className="mt-1 w-full border border-slate-300 rounded-xl p-2.5 text-sm"
                />
              </label>
            </div>
            <div className="flex flex-wrap gap-4 text-xs font-bold">
              <label className="flex items-center gap-2 cursor-pointer"><input type="checkbox" disabled={savingQuick || busy} checked={config.typing_enabled !== false} onChange={e => void handleQuickPatch({ typing_enabled: e.target.checked }, 'تم حفظ خيار محاكاة الكتابة ✅')} /> محاكاة الكتابة (Typing)</label>
              <label className="flex items-center gap-2 cursor-pointer"><input type="checkbox" disabled={savingQuick || busy} checked={config.mark_read_enabled !== false} onChange={e => void handleQuickPatch({ mark_read_enabled: e.target.checked }, 'تم حفظ خيار قراءة الرسائل ✅')} /> قراءة الرسائل (Blue Ticks)</label>
              <label className="flex items-center gap-2 cursor-pointer"><input type="checkbox" disabled={savingQuick || busy} checked={config.reply_with_quote_when_nudged !== false} onChange={e => void handleQuickPatch({ reply_with_quote_when_nudged: e.target.checked }, 'تم حفظ خيار الرد بـ Quote ✅')} /> الرد بـ Quote على النقطة (.) والرسائل المقتبسة</label>
              <label className="flex items-center gap-2 cursor-pointer"><input type="checkbox" disabled={savingQuick || busy} checked={config.abandoned_cart_followup_enabled !== false} onChange={e => void handleQuickPatch({ abandoned_cart_followup_enabled: e.target.checked }, 'تم حفظ خيار تذكير السلة المتروكة ✅')} /> تذكير لطيف بالسلة المتروكة</label>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-black text-slate-900">مصفوفة مزودي الـ LLM والبدائل (Multi-Provider Failover Pool)</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  ضيف أي عدد من المفاتيح والموديلات عبر OpenRouter وRequesty وGoogle Gemini وGroq — لو مزود وصل لـ Rate Limit (429)، الإجنت بيريّحه 60 ثانية وينقل فوراً على اللي بعده!
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(['openrouter', 'requesty', 'gemini', 'groq', 'custom'] as const).map(p => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => addLlmProvider(p)}
                    className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-amber-100 text-slate-800 text-xs font-bold border border-slate-200"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {PROVIDER_DEFAULTS[p].label}
                  </button>
                ))}
              </div>
            </div>

            {(!Array.isArray(config.llm_providers) || config.llm_providers.length === 0) ? (
              <p className="text-xs text-slate-400 bg-slate-50 border border-dashed rounded-xl p-4 text-center">
                لسه ما ضفتش مزودين في المصفوفة — اضغط أحد الأزرار فوق لإضافة OpenRouter أو Requesty أو Gemini (أو استخدم حقول OpenRouter الافتراضية تحت).
              </p>
            ) : (
              <div className="space-y-3">
                {config.llm_providers.map((entry: any) => (
                  <div key={entry.id} className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={entry.enabled !== false}
                          onChange={e => updateLlmProvider(entry.id, { enabled: e.target.checked })}
                          className="accent-amber-500"
                        />
                        <span className="text-[11px] font-black uppercase px-2 py-0.5 rounded bg-slate-900 text-white">{entry.provider}</span>
                        <input
                          value={entry.label || ''}
                          onChange={e => updateLlmProvider(entry.id, { label: e.target.value })}
                          className="border border-slate-300 rounded-lg px-2 py-1 text-xs font-bold bg-white w-44"
                          placeholder="اسم مميز للمزود"
                        />
                      </div>
                      <div className="flex items-center gap-3 text-[11px] font-bold">
                        <label className="flex items-center gap-1">
                          أولوية:
                          <input
                            type="number"
                            min={1}
                            max={99}
                            value={entry.priority ?? 1}
                            onChange={e => updateLlmProvider(entry.id, { priority: Number(e.target.value) })}
                            className="w-12 border rounded px-1 py-0.5 bg-white text-center"
                          />
                        </label>
                        <label className="flex items-center gap-1"><input type="checkbox" checked={entry.supports_vision !== false} onChange={e => updateLlmProvider(entry.id, { supports_vision: e.target.checked })} /> Vision</label>
                        <label className="flex items-center gap-1"><input type="checkbox" checked={entry.supports_tools !== false} onChange={e => updateLlmProvider(entry.id, { supports_tools: e.target.checked })} /> Tools</label>
                        <button type="button" onClick={() => removeLlmProvider(entry.id)} className="text-rose-600 hover:bg-rose-50 p-1 rounded-lg" title="حذف">
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                    <div className="grid sm:grid-cols-3 gap-2">
                      <input
                        dir="ltr"
                        value={entry.model || ''}
                        onChange={e => updateLlmProvider(entry.id, { model: e.target.value })}
                        placeholder="Model ID (e.g. gemini-2.5-flash)"
                        className="border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs bg-white font-mono"
                      />
                      <input
                        dir="ltr"
                        type="password"
                        value={entry.api_key || ''}
                        onChange={e => updateLlmProvider(entry.id, { api_key: e.target.value })}
                        placeholder={entry.has_api_key ? '•••••••• (محفوظ ✓ — اتركه فاضي)' : 'API Key'}
                        className="border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs bg-white"
                      />
                      <input
                        dir="ltr"
                        value={entry.base_url || ''}
                        onChange={e => updateLlmProvider(entry.id, { base_url: e.target.value })}
                        placeholder="Base URL"
                        className="border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs bg-white font-mono"
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            <h3 className="font-black text-slate-900">مفاتيح الخدمات الأساسية والموديلات الافتراضية (تُحفظ مشفرة على السيرفر)</h3>
            <div className="grid sm:grid-cols-2 gap-4">
              {[
                { key: 'openrouter_api_key', label: 'OpenRouter API Key', has: ready.openrouter },
                { key: 'langsmith_api_key', label: 'LangSmith API Key', has: ready.langsmith },
                { key: 'tavily_api_key', label: 'Tavily API Key (بحث المواصفات)', has: ready.tavily },
                { key: 'groq_api_key', label: 'Groq API Key (تفريغ الفويسات)', has: ready.groq },
              ].map(f => (
                <label key={f.key} className="block text-xs font-bold text-slate-700">
                  {f.label} {f.has && <span className="text-emerald-700">(محفوظ ✓)</span>}
                  <input
                    type="password"
                    dir="ltr"
                    placeholder={f.has ? '•••••••• (اتركه فاضياً للإبقاء على المفتاح الحالي)' : 'الصق المفتاح هنا'}
                    value={(secretInputs as any)[f.key]}
                    onChange={e => setSecretInputs({ ...secretInputs, [f.key]: e.target.value })}
                    className="mt-1 w-full border border-slate-300 rounded-xl p-2.5 text-sm"
                  />
                </label>
              ))}

              <label className="block text-xs font-bold text-slate-700">
                موديل OpenRouter الأساسي
                <input
                  dir="ltr"
                  value={config.openrouter_primary_model || ''}
                  onChange={e => setConfig({ ...config, openrouter_primary_model: e.target.value })}
                  className="mt-1 w-full border border-slate-300 rounded-xl p-2.5 text-sm"
                />
              </label>

              <label className="block text-xs font-bold text-slate-700">
                موديل Vision (لتحليل الصور والإيصالات)
                <input
                  dir="ltr"
                  value={config.openrouter_vision_model || ''}
                  onChange={e => setConfig({ ...config, openrouter_vision_model: e.target.value })}
                  className="mt-1 w-full border border-slate-300 rounded-xl p-2.5 text-sm"
                />
              </label>

              <label className="block text-xs font-bold text-slate-700 sm:col-span-2">
                الموديلات الاحتياطية (Fallback Chain — موديل في كل سطر)
                <textarea
                  dir="ltr"
                  rows={2}
                  value={listToText(config.openrouter_fallback_models)}
                  onChange={e => setConfig({ ...config, openrouter_fallback_models: e.target.value })}
                  className="mt-1 w-full border border-slate-300 rounded-xl p-2.5 text-xs font-mono"
                />
              </label>

              <label className="block text-xs font-bold text-slate-700">
                اسم مشروع LangSmith
                <input
                  dir="ltr"
                  value={config.langsmith_project || ''}
                  onChange={e => setConfig({ ...config, langsmith_project: e.target.value })}
                  className="mt-1 w-full border border-slate-300 rounded-xl p-2.5 text-sm"
                />
              </label>

              <label className="block text-xs font-bold text-slate-700">
                الكوبونات المسموح للإجنت يعرضها (مفصولة بفاصلة)
                <input
                  dir="ltr"
                  value={listToText(config.allowed_coupon_codes).replace(/\n/g, ', ')}
                  onChange={e => setConfig({ ...config, allowed_coupon_codes: e.target.value })}
                  className="mt-1 w-full border border-slate-300 rounded-xl p-2.5 text-sm"
                  placeholder="JOE10, WELCOME50"
                />
              </label>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            <h3 className="font-black text-slate-900">شخصية الإجنت وقواعد الرد</h3>
            <label className="block text-xs font-bold text-slate-700">
              System Prompt الأساسي
              <textarea
                rows={8}
                value={config.system_prompt || ''}
                onChange={e => setConfig({ ...config, system_prompt: e.target.value })}
                className="mt-1 w-full border border-slate-300 rounded-xl p-3 text-xs leading-relaxed"
              />
            </label>
            <label className="block text-xs font-bold text-slate-700">
              قواعد البيع الإضافية
              <textarea
                rows={4}
                value={config.sales_rules || ''}
                onChange={e => setConfig({ ...config, sales_rules: e.target.value })}
                className="mt-1 w-full border border-slate-300 rounded-xl p-3 text-xs leading-relaxed"
              />
            </label>
            <div className="flex justify-end">
              <button
                onClick={handleSaveConfig}
                disabled={busy}
                className="flex items-center gap-2 px-6 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-sm disabled:opacity-60"
              >
                <Save className="w-4 h-4" />
                حفظ كل الإعدادات
              </button>
            </div>
          </div>
        </div>
      )}

      {/* === TAB: RAG & SALES BOOKS === */}
      {subTab === 'rag' && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="font-black text-slate-900">نظام الـ Hybrid RAG (كتب المبيعات + الكتالوج الحي + سياسات المتجر)</h3>
              <p className="text-xs text-slate-500 mt-1">
                {ragEmbReady
                  ? 'وضع Vector (Gemini gemini-embedding-001 768d) + Trigram Hybrid مفعّل ✅'
                  : 'يعمل حالياً بوضع Trigram Lexical — أضف مفتاح Google Gemini في المصفوفة لتفعيل Vector Embeddings تلقائياً.'}
              </p>
            </div>
            <button
              onClick={handleSyncRag}
              disabled={busy}
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs disabled:opacity-60"
            >
              <RefreshCw className="w-4 h-4" />
              مزامنة الكتالوج والكتب الآن
            </button>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {ragStats.map((st: any) => (
              <div key={st.collection} className="bg-white border border-slate-200 rounded-2xl p-4">
                <p className="text-xs font-bold text-slate-500">{st.collection}</p>
                <p className="text-2xl font-black text-slate-900 mt-1">{st.active_chunks}</p>
                <p className="text-[11px] text-emerald-700 mt-1">Vector Embeddings: {st.embedded_chunks}</p>
              </div>
            ))}
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
            <h4 className="font-black text-sm">إضافة قاعدة بيع / مقتطف كتاب / FAQ جديد للـ RAG</h4>
            <div className="grid sm:grid-cols-3 gap-3">
              <input value={ragTitle} onChange={e => setRagTitle(e.target.value)} placeholder="العنوان (مثال: التعامل مع اعتراض الضمان)" className="border border-slate-300 rounded-xl px-3 py-2 text-xs" />
              <input value={ragSource} onChange={e => setRagSource(e.target.value)} placeholder="الكتاب / المصدر" className="border border-slate-300 rounded-xl px-3 py-2 text-xs" />
              <select value={ragCollection} onChange={e => setRagCollection(e.target.value as any)} className="border border-slate-300 rounded-xl px-3 py-2 text-xs bg-white">
                <option value="sales_playbook">كتاب / تكتيك مبيعات (sales_playbook)</option>
                <option value="custom_knowledge">معرفة خاصة بجو ستور (custom_knowledge)</option>
              </select>
            </div>
            <input value={ragTags} onChange={e => setRagTags(e.target.value)} placeholder="كلمات دلالية مفصولة بفاصلة (مثال: غالي، ضمان، خصم)" className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs" />
            <textarea rows={4} value={ragContent} onChange={e => setRagContent(e.target.value)} placeholder="اكتب النص الكامل اللي عاوز مدير المبيعات يطبقه أو يرجع له..." className="w-full border border-slate-300 rounded-xl p-3 text-xs" />
            <div className="flex justify-end">
              <button onClick={handleSaveRagChunk} disabled={busy || !ragTitle.trim() || !ragContent.trim()} className="px-5 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold disabled:opacity-50">
                حفظ في RAG
              </button>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-5 overflow-x-auto">
            <h4 className="font-black text-sm mb-3">المقاطع النشطة (كتب المبيعات والسياسات والمعرفة المخصصة) — {ragChunks.length}</h4>
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b text-slate-500">
                  <th className="py-2 px-2 text-start">العنوان</th>
                  <th className="py-2 px-2 text-start">المصدر / الكتاب</th>
                  <th className="py-2 px-2 text-start">القسم</th>
                  <th className="py-2 px-2 text-start">Vector</th>
                  <th className="py-2 px-2 text-start">حذف</th>
                </tr>
              </thead>
              <tbody>
                {ragChunks.map((ch: any) => (
                  <tr key={ch.id} className="border-b last:border-0">
                    <td className="py-2 px-2 font-bold">{ch.title}</td>
                    <td className="py-2 px-2 text-slate-600">{ch.source_book || '-'}</td>
                    <td className="py-2 px-2">{ch.collection}</td>
                    <td className="py-2 px-2">{ch.has_embedding ? '✅' : '⏳ Trigram'}</td>
                    <td className="py-2 px-2">
                      <button onClick={() => handleDeleteRagChunk(ch.id)} className="text-rose-600 font-bold hover:underline">حذف</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* === TAB 3: LIVE INBOX === */}
      {subTab === 'inbox' && (
        <div className="grid lg:grid-cols-[340px_1fr] gap-4 min-h-[540px]">
          <div className="bg-white border border-slate-200 rounded-2xl p-3 overflow-y-auto max-h-[650px] space-y-2">
            <div className="flex items-center justify-between px-2 pb-2 border-b">
              <h3 className="font-black text-sm">المحادثات ({conversations.length})</h3>
              <button onClick={loadInbox} className="text-xs text-amber-700 font-bold hover:underline">تحديث</button>
            </div>
            {conversations.length === 0 && (
              <p className="text-xs text-slate-500 text-center py-8">لسه مفيش محادثات مسجلة.</p>
            )}
            {conversations.map(c => {
              const st = STAGE_LABELS[c.stage] || STAGE_LABELS.new;
              return (
                <button
                  key={c.id}
                  onClick={() => openConversation(c.id)}
                  className={`w-full text-start p-3 rounded-xl border transition ${selectedConvId === c.id ? 'bg-amber-50 border-amber-300' : 'border-slate-100 hover:bg-slate-50'}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-sm truncate">{c.customer_name || c.phone || c.id}</span>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${st.cls}`}>{st.label}</span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1 truncate" dir="ltr">{c.phone || c.contact_jid}</p>
                  {c.summary && <p className="text-[11px] text-slate-600 mt-1 line-clamp-1">{c.summary}</p>}
                  {c.bot_paused && <span className="inline-block mt-1 text-[10px] font-bold text-rose-700 bg-rose-50 px-2 py-0.5 rounded-full">البوت متوقف ⏸</span>}
                </button>
              );
            })}
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl flex flex-col max-h-[650px]">
            {!selectedConv ? (
              <div className="flex-1 flex items-center justify-center text-sm text-slate-400 p-10">
                اختر محادثة لعرض التفاصيل والرسائل
              </div>
            ) : (
              <>
                <div className="p-4 border-b flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-black text-sm">{selectedConv.customer_name || selectedConv.phone}</p>
                    <p className="text-xs text-slate-500" dir="ltr">{selectedConv.phone} • {selectedConv.preferred_governorate || 'المحافظة غير معروفة'}</p>
                  </div>
                  <button
                    onClick={() => handleTogglePause(selectedConv.id, !selectedConv.bot_paused)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold ${selectedConv.bot_paused ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'}`}
                  >
                    {selectedConv.bot_paused ? <><Play className="w-3.5 h-3.5" /> تشغيل البوت</> : <><Pause className="w-3.5 h-3.5" /> إيقاف البوت</>}
                  </button>
                </div>
                <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-slate-50">
                  {convMessages.map(m => (
                    <div key={m.id} className={`flex ${m.direction === 'inbound' ? 'justify-start' : 'justify-end'}`}>
                      <div className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-xs shadow-sm ${m.direction === 'inbound' ? 'bg-white border border-slate-200 text-slate-900' : m.sender_role === 'human_agent' ? 'bg-slate-800 text-white' : 'bg-emerald-600 text-white'}`}>
                        {m.media_meta?.quotedText && (
                          <div className="mb-1.5 p-1.5 rounded-lg bg-black/10 text-[10px] border-s-2 border-amber-400">
                            رد على: {m.media_meta.quotedText}
                          </div>
                        )}
                        {m.media_meta?.transcription && (
                          <div className="mb-1 text-[10px] opacity-80">🎤 تفريغ فويس: {m.media_meta.transcription}</div>
                        )}
                        {m.media_meta?.isReceipt && (
                          <div className="mb-1 text-[10px] font-bold bg-amber-100 text-amber-900 px-2 py-0.5 rounded">🧾 إيصال تحويل (مراجعة يدوية)</div>
                        )}
                        <p className="whitespace-pre-wrap leading-relaxed">{m.text}</p>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="p-3 border-t flex gap-2">
                  <input
                    value={manualText}
                    onChange={e => setManualText(e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && handleSendManual()}
                    placeholder="اكتب رد يدوي (هيوقف البوت تلقائي على الشات ده)..."
                    className="flex-1 border border-slate-300 rounded-xl px-3 py-2 text-xs"
                  />
                  <button
                    onClick={handleSendManual}
                    disabled={busy || !manualText.trim()}
                    className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold flex items-center gap-1 disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5" /> إرسال
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* === TAB 4: SIMULATOR === */}
      {subTab === 'simulator' && (
        <div className="grid lg:grid-cols-[1fr_360px] gap-4">
          <div className="bg-white border border-slate-200 rounded-2xl flex flex-col min-h-[520px]">
            <div className="p-4 border-b flex items-center justify-between">
              <div>
                <h3 className="font-black text-sm">ساحة اختبار الإجنت الحية (على منتجات وأسعار Neon DB الفعلية)</h3>
                <p className="text-[11px] text-slate-500">جرّب النقطة (.) المقتبسة، دفعات الرسائل المتتالية، صور الإيصالات والمنتجات، والموقع الجغرافي.</p>
              </div>
              <button onClick={handleResetSim} className="text-xs text-rose-700 font-bold hover:underline">مسح المحادثة</button>
            </div>
            <div className="flex-1 p-4 space-y-3 overflow-y-auto bg-slate-50 max-h-[380px]">
              {simMessages.length === 0 && (
                <p className="text-xs text-slate-400 text-center py-10">ابعت أي رسالة زي: "عاوز سماعة بلوتوث في حدود 1000 جنيه" أو جرّب "." مع رسالة مقتبسة!</p>
              )}
              {simMessages.map((m, idx) => (
                <div key={idx} className={`flex ${m.role === 'user' ? 'justify-start' : 'justify-end'}`}>
                  <div className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs ${m.role === 'user' ? 'bg-white border border-slate-200' : m.role === 'error' ? 'bg-rose-50 border border-rose-200 text-rose-800' : 'bg-emerald-600 text-white'}`}>
                    {m.quoted && <div className="text-[10px] mb-1 px-2 py-1 rounded bg-amber-50 text-amber-900 border-s-2 border-amber-500">↩ منشن: {m.quoted}</div>}
                    <p className="whitespace-pre-wrap leading-relaxed">{m.text}</p>
                  </div>
                </div>
              ))}
            </div>
            <div className="p-4 border-t space-y-2">
              <div className="grid sm:grid-cols-2 gap-2">
                <input
                  value={simQuotedText}
                  onChange={e => setSimQuotedText(e.target.value)}
                  placeholder="اختياري: نص رسالة مقتبسة (لتجربة . )"
                  className="border border-slate-200 rounded-xl px-3 py-1.5 text-xs bg-slate-50"
                />
                <input
                  value={simBatchExtra}
                  onChange={e => setSimBatchExtra(e.target.value)}
                  placeholder="اختياري: رسالة تانية متتالية في نفس الدفعة"
                  className="border border-slate-200 rounded-xl px-3 py-1.5 text-xs bg-slate-50"
                />
              </div>
              <div className="grid sm:grid-cols-2 gap-2">
                <label className="flex items-center gap-2 border border-slate-200 rounded-xl px-3 py-1.5 text-xs bg-slate-50">
                  <MapPin className="w-3.5 h-3.5 text-slate-500" />
                  <input
                    value={simLocation}
                    onChange={e => setSimLocation(e.target.value)}
                    placeholder="اختياري: لوكيشن (مثل أسيوط)"
                    className="bg-transparent flex-1 outline-none"
                  />
                </label>
                <label className="flex items-center gap-2 border border-slate-200 rounded-xl px-3 py-1.5 text-xs bg-slate-50 cursor-pointer">
                  <ImagePlus className="w-3.5 h-3.5 text-slate-500" />
                  <span>{simImageB64 ? 'تم اختيار صورة ✓' : 'اختياري: ارفع صورة منتج / إيصال'}</span>
                  <input type="file" accept="image/*" className="hidden" onChange={e => handleSimImage(e.target.files?.[0])} />
                </label>
              </div>
              <div className="flex gap-2">
                <input
                  value={simText}
                  onChange={e => setSimText(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && handleRunSimulator()}
                  placeholder="اكتب رسالة العميل..."
                  className="flex-1 border border-slate-300 rounded-xl px-3 py-2.5 text-sm"
                />
                <button
                  onClick={handleRunSimulator}
                  disabled={busy}
                  className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs flex items-center gap-1.5 disabled:opacity-60"
                >
                  <Send className="w-4 h-4" />
                  {busy ? 'بيفكر...' : 'إرسال'}
                </button>
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3 text-xs">
            <h4 className="font-black text-sm flex items-center gap-2"><Quote className="w-4 h-4 text-amber-600" /> تفاصيل آخر رد (Trace)</h4>
            {!simLastRun ? (
              <p className="text-slate-400">ابعت رسالة اختبار عشان تشوف الأدوات اللي اتنادت والتوكنز ورابط LangSmith.</p>
            ) : (
              <div className="space-y-2">
                <p><strong>الحالة:</strong> {simLastRun.status}</p>
                <p><strong>الموديل:</strong> <code dir="ltr">{simLastRun.modelUsed || '-'}</code></p>
                <p><strong>المرحلة / النية:</strong> {simLastRun.stage || '-'} / {simLastRun.intent || '-'}</p>
                <p><strong>الزمن / التوكنز:</strong> {simLastRun.latencyMs}ms • {simLastRun.totalTokens} tokens</p>
                {simLastRun.guardrailFlags?.length > 0 && (
                  <p className="text-amber-800 bg-amber-50 p-2 rounded-lg"><strong>Guardrails:</strong> {simLastRun.guardrailFlags.join(', ')}</p>
                )}
                {simLastRun.langsmithTraceUrl && (
                  <a href={simLastRun.langsmithTraceUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-blue-700 font-bold hover:underline">
                    فتح Trace في LangSmith <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
                {simLastRun.ragSummary && (
                  <div className="bg-indigo-50 border border-indigo-200 rounded-lg p-2 space-y-1">
                    <p className="font-bold text-indigo-900">RAG ({simLastRun.ragSummary.mode})</p>
                    <p className="text-[11px] text-indigo-800">كتب مبيعات: {simLastRun.ragSummary.playbooks?.length || 0} • منتجات حية: {simLastRun.ragSummary.products} • سياسات: {simLastRun.ragSummary.policies}</p>
                    {simLastRun.ragSummary.playbooks?.length > 0 && (
                      <ul className="list-disc ps-4 text-[10px] text-indigo-700">
                        {simLastRun.ragSummary.playbooks.map((pb: string, i: number) => <li key={i}>{pb}</li>)}
                      </ul>
                    )}
                  </div>
                )}
                <div className="border-t pt-2">
                  <p className="font-bold mb-1">الأدوات المُستدعاة ({simLastRun.toolsCalled?.length || 0}):</p>
                  {(simLastRun.toolsCalled || []).map((t: any, i: number) => (
                    <div key={i} className="bg-slate-50 border rounded-lg p-2 mb-1.5" dir="ltr">
                      <span className={t.ok ? 'text-emerald-700 font-bold' : 'text-rose-700 font-bold'}>{t.name}</span>
                      <pre className="text-[10px] text-slate-600 mt-1 overflow-x-auto">{JSON.stringify(t.args)}</pre>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* === TAB 5: LOGS & STOCK REQUESTS === */}
      {subTab === 'logs' && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-2xl p-5 overflow-x-auto">
            <h3 className="font-black text-sm mb-3">سجل تشغيلات الإجنت (LangSmith Runs)</h3>
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b text-slate-500 text-start">
                  <th className="py-2 px-2 text-start">الوقت</th>
                  <th className="py-2 px-2 text-start">الحالة</th>
                  <th className="py-2 px-2 text-start">الموديل</th>
                  <th className="py-2 px-2 text-start">التوكنز</th>
                  <th className="py-2 px-2 text-start">الزمن</th>
                  <th className="py-2 px-2 text-start">الأدوات</th>
                  <th className="py-2 px-2 text-start">Trace</th>
                </tr>
              </thead>
              <tbody>
                {runs.map(r => (
                  <tr key={r.id} className="border-b last:border-0">
                    <td className="py-2 px-2 whitespace-nowrap">{new Date(r.created_at).toLocaleString('ar-EG')}</td>
                    <td className="py-2 px-2 font-bold">{r.status}</td>
                    <td className="py-2 px-2 font-mono text-[11px]" dir="ltr">{r.model_used || '-'}</td>
                    <td className="py-2 px-2">{r.total_tokens}</td>
                    <td className="py-2 px-2">{r.latency_ms}ms</td>
                    <td className="py-2 px-2">{Array.isArray(r.tools_called) ? r.tools_called.map((t: any) => t.name).join(', ') : '-'}</td>
                    <td className="py-2 px-2">
                      {r.langsmith_trace_url ? (
                        <a href={r.langsmith_trace_url} target="_blank" rel="noreferrer" className="text-blue-700 font-bold inline-flex items-center gap-1 hover:underline">
                          LangSmith <ExternalLink className="w-3 h-3" />
                        </a>
                      ) : '-'}
                    </td>
                  </tr>
                ))}
                {runs.length === 0 && <tr><td colSpan={7} className="text-center py-6 text-slate-400">مفيش سجلات بعد.</td></tr>}
              </tbody>
            </table>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-5 overflow-x-auto">
            <h3 className="font-black text-sm mb-3 flex items-center gap-2"><PackageSearch className="w-4 h-4 text-amber-600" /> طلبات المنتجات الخلصانة / المطلوبة من العملاء</h3>
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b text-slate-500">
                  <th className="py-2 px-2 text-start">المنتج المطلوب</th>
                  <th className="py-2 px-2 text-start">العميل</th>
                  <th className="py-2 px-2 text-start">الحالة</th>
                  <th className="py-2 px-2 text-start">إجراء</th>
                </tr>
              </thead>
              <tbody>
                {stockRequests.map(sr => (
                  <tr key={sr.id} className="border-b last:border-0">
                    <td className="py-2 px-2 font-bold">{sr.requested_query}</td>
                    <td className="py-2 px-2" dir="ltr">{sr.customer_name || ''} {sr.customer_phone || ''}</td>
                    <td className="py-2 px-2">{sr.status}</td>
                    <td className="py-2 px-2 flex gap-2">
                      <button onClick={() => handleUpdateStockReq(sr.id, 'notified')} className="text-emerald-700 font-bold hover:underline">تم الإبلاغ</button>
                      <button onClick={() => handleUpdateStockReq(sr.id, 'closed')} className="text-slate-600 hover:underline">إغلاق</button>
                    </td>
                  </tr>
                ))}
                {stockRequests.length === 0 && <tr><td colSpan={4} className="text-center py-6 text-slate-400">لا توجد طلبات توفر حالياً.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
