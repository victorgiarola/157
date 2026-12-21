import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Search,
  Zap,
  Tag,
  Share2,
  ExternalLink,
  Copy,
  Check,
  Star,
  Download,
  RefreshCw,
  ShoppingBag,
  Percent,
  MessageCircle,
  Eye,
  Bot,
  Play,
  Pause,
  QrCode,
  Clock,
  Radio,
  Sliders,
  CheckCircle2,
  Send,
  HelpCircle,
  Moon,
  Sun,
  ShieldCheck,
  Smartphone,
  AlertTriangle
} from 'lucide-react';

const CATEGORIES = [
  { id: 'ofertas', name: '⚡ OFERTAS RELÂMPAGO (Até 80% OFF)', icon: '⚡' },
  { id: 'geral', name: '🏆 Geral (Mais Vendidos)', icon: '🏆' },
  { id: 'perfumes', name: '💐 Perfumes & Beleza', icon: '💐' },
  { id: 'moda', name: '👟 Tênis, Roupas & Moda', icon: '👟' },
  { id: 'relogios', name: '⌚ Relógios, Joias & Presentes', icon: '⌚' },
  { id: 'casa', name: '🏠 Casa & Cozinha', icon: '🏠' },
  { id: 'eletrodomesticos', name: '🍳 Eletrodomésticos & Cozinha', icon: '🍳' },
  { id: 'eletronicos', name: '🎧 Eletrônicos & Áudio', icon: '🎧' },
  { id: 'celulares', name: '📱 Celulares & Acessórios', icon: '📱' },
  { id: 'esportes', name: '⚽ Esportes & Fitness', icon: '⚽' },
];

const DEFAULT_NICHES = [
  { id: 'geral', name: '⚡ Geral / Lifestyle', description: 'Perfumes, tênis, roupas, relógios, joias, casa e achadinhos' },
  { id: 'casa', name: '🏠 Casa & Cozinha', description: 'Panelas, potes, air fryer, cafeteira, cama/banho e utilidades' },
  { id: 'pet', name: '🐾 Pet Shop', description: 'Ração, petiscos, areia, tapete higiênico, antipulgas e acessórios pet' },
  { id: 'perfumaria', name: '💐 Perfumaria & Beleza', description: 'Perfumes importados/nacionais, colônias, kits presente e cuidados' },
  { id: 'tenis', name: '👟 Somente Tênis', description: 'Apenas tênis esportivos, casuais e corrida (sem roupas ou acessórios)' },
  { id: 'relogios_cordoes', name: '⌚ Relógios, Cordões & Joias', description: 'Relógios de pulso, cordões, correntes, prata 925, pulseiras e pingentes' },
  { id: 'adidas_nike', name: '🔥 Adidas & Nike Originais', description: 'Somente produtos Adidas e Nike originais (tênis, roupas, mochilas)' },
  { id: 'volta_as_aulas', name: '🎒 Volta às Aulas', description: 'Somente material escolar: mochilas, estojos, lancheiras, cadernos, lápis e canetas' }
];

export default function App() {
  const [activeTab, setActiveTab] = useState('radar');
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedCategory, setSelectedCategory] = useState('ofertas');
  const [searchQuery, setSearchQuery] = useState('');
  const [minDiscount, setMinDiscount] = useState(0);
  const [maxPrice, setMaxPrice] = useState(1000);
  const [copiedId, setCopiedId] = useState(null);
  const [previewProduct, setPreviewProduct] = useState(null);
  
  // Tag de afiliado
  const [affiliateTag, setAffiliateTag] = useState(() => {
    return localStorage.getItem('ml_affiliate_tag') || 'givi713407';
  });
  const [copyStyle, setCopyStyle] = useState('urgencia');

  // Estado da Automação WhatsApp
  const [waStatus, setWaStatus] = useState('disconnected');
  const [waError, setWaError] = useState(null);
  const [qrCode, setQrCode] = useState(null);
  const [pairingCode, setPairingCode] = useState(null);
  const [connectMethod, setConnectMethod] = useState('qr');
  const [phoneInput, setPhoneInput] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);
  const [isAutoPosting, setIsAutoPosting] = useState(false);
  const [groups, setGroups] = useState([]);
  const DEFAULT_GROUP_ID = '120363410039530708@g.us';
  const DEFAULT_GROUP_NAME = 'GARIMPO DE OFERTAS ML';

  const [selectedGroup, setSelectedGroup] = useState(DEFAULT_GROUP_ID);
  const [manualGroupName, setManualGroupName] = useState(DEFAULT_GROUP_NAME);
  const [loadingGroups, setLoadingGroups] = useState(false);
  const groupsRef = useRef([]);
  const selectedGroupRef = useRef(DEFAULT_GROUP_ID);
  const manualGroupNameRef = useRef(DEFAULT_GROUP_NAME);
  const loadingGroupsRef = useRef(false);
  const configLoadedRef = useRef(false);

  const [delaysInput, setDelaysInput] = useState('3, 5, 7, 9, 12, 15, 25');
  const [minAutoDiscount, setMinAutoDiscount] = useState(25);
  const [nextPostTimestamp, setNextPostTimestamp] = useState(null);
  const [countdown, setCountdown] = useState('');
  const [postLogs, setPostLogs] = useState([]);
  const [testSending, setTestSending] = useState(false);
  const [testFeedback, setTestFeedback] = useState(null);
  const [searchingGroup, setSearchingGroup] = useState(false);
  const [groupFeedback, setGroupFeedback] = useState(null);

  // Repouso Noturno e Blindagem Anti-Bot
  const [isNightSleep, setIsNightSleep] = useState(false);
  const [nextWakeFormatted, setNextWakeFormatted] = useState('07:30');
  const [nightPauseEnabled, setNightPauseEnabled] = useState(true);
  const [nightStart, setNightStart] = useState('07:30');
  const [nightEnd, setNightEnd] = useState('21:30');

  // Aba Grupos & Nichos (Multi-Grupo Individual)
  const [nicheProfiles, setNicheProfiles] = useState(DEFAULT_NICHES);
  const [nicheGroups, setNicheGroups] = useState([]);
  const [editingNicheGroupId, setEditingNicheGroupId] = useState(null);
  const [ngSelectedGroupId, setNgSelectedGroupId] = useState('');
  const [ngManualGroupName, setNgManualGroupName] = useState('');
  const [ngNiches, setNgNiches] = useState(['casa']);
  const [ngIntervalMinutes, setNgIntervalMinutes] = useState(25);
  const [ngMaxPrice, setNgMaxPrice] = useState(0);
  const [ngCopyStyle, setNgCopyStyle] = useState('urgencia');
  const [ngSaving, setNgSaving] = useState(false);
  const [ngTestingId, setNgTestingId] = useState(null);
  const [ngFeedback, setNgFeedback] = useState(null);

  const fetchNicheGroups = async () => {
    try {
      const res = await fetch('/api/niche-groups');
      const data = await res.json();
      if (data.success) {
        if (Array.isArray(data.niches) && data.niches.length > 0) setNicheProfiles(data.niches);
        setNicheGroups(data.groups || []);
      }
    } catch (e) { }
  };

  const toggleNgNiche = (nicheId) => {
    setNgNiches(prev => {
      if (nicheId === 'geral') return ['geral'];
      const withoutGeral = prev.filter(n => n !== 'geral');
      if (withoutGeral.includes(nicheId)) {
        const next = withoutGeral.filter(n => n !== nicheId);
        return next.length > 0 ? next : ['geral'];
      }
      return [...withoutGeral, nicheId];
    });
  };

  const handleSaveNicheGroup = async () => {
    const chosenGroupObj = groups.find(g => g.id === ngSelectedGroupId);
    const finalGroupId = ngSelectedGroupId || '';
    const finalGroupName = (ngManualGroupName.trim() || chosenGroupObj?.name || '').trim();
    if (!finalGroupId && !finalGroupName) {
      setNgFeedback({ type: 'error', text: 'Selecione um grupo na lista ou digite o nome do grupo.' });
      return;
    }
    setNgSaving(true);
    setNgFeedback(null);
    try {
      const res = await fetch('/api/niche-groups', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: editingNicheGroupId || undefined,
          groupId: finalGroupId,
          groupName: finalGroupName,
          niches: ngNiches,
          intervalMinutes: Number(ngIntervalMinutes) || 25,
          maxPrice: Number(ngMaxPrice) || 0,
          copyStyle: ngCopyStyle,
          enabled: true
        })
      });
      const data = await res.json();
      if (data.success) {
        setNicheGroups(data.groups || []);
        setEditingNicheGroupId(null);
        setNgSelectedGroupId('');
        setNgManualGroupName('');
        setNgNiches(['casa']);
        setNgIntervalMinutes(25);
        setNgMaxPrice(0);
        setNgFeedback({ type: 'success', text: `✅ Grupo "${data.group.groupName}" salvo com sucesso!` });
      } else {
        setNgFeedback({ type: 'error', text: data.error || 'Erro ao salvar grupo.' });
      }
    } catch (e) {
      setNgFeedback({ type: 'error', text: 'Erro de conexão ao salvar grupo.' });
    } finally {
      setNgSaving(false);
    }
  };

  const handleToggleNicheGroup = async (grp) => {
    try {
      const res = await fetch(`/api/niche-groups/${grp.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: !grp.enabled })
      });
      const data = await res.json();
      if (data.success) setNicheGroups(data.groups || []);
    } catch (e) { }
  };

  const handleDeleteNicheGroup = async (grp) => {
    if (!window.confirm(`Remover o grupo "${grp.groupName}" da automação por nicho?`)) return;
    try {
      const res = await fetch(`/api/niche-groups/${grp.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (data.success) {
        setNicheGroups(data.groups || []);
        setNgFeedback({ type: 'success', text: `🗑️ Grupo "${grp.groupName}" removido.` });
      }
    } catch (e) { }
  };

  const handleEditNicheGroup = (grp) => {
    setEditingNicheGroupId(grp.id);
    setNgSelectedGroupId(grp.groupId || '');
    setNgManualGroupName(grp.groupName || '');
    setNgNiches(Array.isArray(grp.niches) && grp.niches.length ? grp.niches : ['geral']);
    setNgIntervalMinutes(grp.intervalMinutes || 25);
    setNgMaxPrice(grp.maxPrice || 0);
    setNgCopyStyle(grp.copyStyle || 'urgencia');
    setNgFeedback(null);
  };

  const handleTestNicheGroup = async (grp) => {
    setNgTestingId(grp.id);
    setNgFeedback(null);
    try {
      const res = await fetch(`/api/niche-groups/${grp.id}/test`, { method: 'POST' });
      const data = await res.json();
      if (data.success) {
        setNgFeedback({ type: 'success', text: `✅ Teste enviado em "${data.groupName}": ${data.productTitle} (${data.priceFormatted})` });
        fetchNicheGroups();
      } else {
        setNgFeedback({ type: 'error', text: data.error || 'Nenhuma oferta encontrada para esse nicho agora.' });
      }
    } catch (e) {
      setNgFeedback({ type: 'error', text: 'Erro ao disparar teste para o grupo.' });
    } finally {
      setNgTestingId(null);
    }
  };

  const handleTagChange = (val) => {
    setAffiliateTag(val);
    localStorage.setItem('ml_affiliate_tag', val);
  };

  const updateTargetGroup = async (groupId, groupName) => {
    setSelectedGroup(groupId);
    selectedGroupRef.current = groupId;
    setManualGroupName(groupName);
    manualGroupNameRef.current = groupName;
    try {
      await fetch('/api/whatsapp/autopost/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetGroupId: groupId,
          targetGroupName: groupName
        })
      });
      setGroupFeedback({
        type: 'success',
        text: `✅ Grupo "${groupName}" selecionado e salvo! ${isAutoPosting ? 'O robô enviará os próximos disparos para cá.' : ''}`
      });
    } catch (e) {
      console.warn('Erro ao salvar grupo:', e);
    }
  };

  const handleFindGroup = async () => {
    const query = manualGroupName.trim();
    if (!query) {
      alert('Digite o nome do grupo ou cole o link de convite (ex: https://chat.whatsapp.com/...)');
      return;
    }

    setSearchingGroup(true);
    setGroupFeedback(null);
    try {
      const res = await fetch('/api/whatsapp/find-group', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query })
      });
      const data = await res.json();
      if (data.success && data.group) {
        setGroups(prev => {
          const exists = prev.some(g => g.id === data.group.id);
          const next = exists ? prev : [data.group, ...prev];
          groupsRef.current = next;
          return next;
        });
        await updateTargetGroup(data.group.id, data.group.name);
      } else {
        setGroupFeedback({ type: 'error', text: data.error || 'Grupo não encontrado.' });
      }
    } catch (err) {
      setGroupFeedback({ type: 'error', text: 'Erro ao conectar ao servidor para localizar grupo.' });
    } finally {
      setSearchingGroup(false);
    }
  };

  const fetchProducts = async (catId, force = false) => {
    setLoading(true);
    try {
      const url = `/api/mine?category=${catId}${force ? `&force=true&_t=${Date.now()}` : ''}`;
      const res = await fetch(url);
      const data = await res.json();
      if (data.success) {
        setProducts(data.products || []);
      }
    } catch (err) {
      console.warn('Erro ao conectar com API local:', err);
    } finally {
      setLoading(false);
    }
  };

  const checkWaStatus = async () => {
    try {
      const res = await fetch('/api/whatsapp/status');
      const data = await res.json();
      setWaStatus(data.status);
      setQrCode(data.qrCode);
      setPairingCode(data.pairingCode || null);
      setWaError(data.lastError || null);
      setIsAutoPosting(data.isAutoPosting);
      setNextPostTimestamp(data.nextPostTimestamp);
      setPostLogs(data.logs || []);
      setIsNightSleep(data.isNightSleep || false);
      if (data.nextWakeFormatted) {
        setNextWakeFormatted(data.nextWakeFormatted);
      }

      if (data.autoPostConfig) {
        if (!configLoadedRef.current) {
          configLoadedRef.current = true;
          if (data.autoPostConfig.targetGroupId) {
            setSelectedGroup(data.autoPostConfig.targetGroupId);
            selectedGroupRef.current = data.autoPostConfig.targetGroupId;
          }
          if (data.autoPostConfig.targetGroupName) {
            setManualGroupName(data.autoPostConfig.targetGroupName);
            manualGroupNameRef.current = data.autoPostConfig.targetGroupName;
          }
          if (data.autoPostConfig.delays && Array.isArray(data.autoPostConfig.delays)) {
            setDelaysInput(data.autoPostConfig.delays.join(', '));
          }
          if (data.autoPostConfig.copyStyle) {
            setCopyStyle(data.autoPostConfig.copyStyle);
          }
          if (data.autoPostConfig.minDiscount) {
            setMinAutoDiscount(data.autoPostConfig.minDiscount);
          }
        }

        if (data.autoPostConfig.operatingHours) {
          if (data.autoPostConfig.operatingHours.enabled !== undefined) {
            setNightPauseEnabled(data.autoPostConfig.operatingHours.enabled);
          }
          if (data.autoPostConfig.operatingHours.start) {
            setNightStart(data.autoPostConfig.operatingHours.start);
          }
          if (data.autoPostConfig.operatingHours.end) {
            setNightEnd(data.autoPostConfig.operatingHours.end);
          }
        }
      }

      if (data.status === 'ready' && groupsRef.current.length === 0 && !loadingGroupsRef.current) {
        fetchGroups(false);
      }
    } catch (err) {
      // Servidor iniciando
    }
  };

  const updateOperatingHoursConfig = async (enabled, start, end) => {
    try {
      await fetch('/api/whatsapp/autopost/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operatingHours: { enabled, start, end }
        })
      });
    } catch (e) {}
  };

  const fetchGroups = async (force = false) => {
    if (loadingGroupsRef.current && !force) return;
    loadingGroupsRef.current = true;
    setLoadingGroups(true);
    try {
      const res = await fetch(`/api/whatsapp/groups${force ? '?force=true' : ''}`);
      const data = await res.json();
      if (data.success && data.groups && data.groups.length > 0) {
        setGroups(data.groups);
        groupsRef.current = data.groups;

        // Prioriza o grupo padrão GARIMPO DE OFERTAS ML
        const defaultMatched = data.groups.find(g => g.id === DEFAULT_GROUP_ID || (g.name && g.name.includes('GARIMPO')));
        if (!selectedGroupRef.current) {
          const target = defaultMatched || data.groups[0];
          setSelectedGroup(target.id);
          selectedGroupRef.current = target.id;
          setManualGroupName(target.name);
          manualGroupNameRef.current = target.name;
        } else {
          // Se o selecionado atual for o grupo padrão, garante que está com o id exato
          if (selectedGroupRef.current === DEFAULT_GROUP_ID && defaultMatched) {
            setSelectedGroup(defaultMatched.id);
            setManualGroupName(defaultMatched.name);
            manualGroupNameRef.current = defaultMatched.name;
          } else {
            const found = data.groups.find(g => g.id === selectedGroupRef.current);
            if (found && !manualGroupNameRef.current) {
              setManualGroupName(found.name);
              manualGroupNameRef.current = found.name;
            }
          }
        }
      }
    } catch (err) {
      console.warn('Erro ao buscar grupos:', err);
    } finally {
      setLoadingGroups(false);
      loadingGroupsRef.current = false;
    }
  };

  const connectWhatsApp = async (phone = null) => {
    try {
      setWaStatus('authenticating');
      setPairingCode(null);
      setWaError(null);
      await fetch('/api/whatsapp/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phoneNumber: phone || null })
      });
    } catch (err) {
      console.error(err);
    }
  };

  const resetWhatsApp = async () => {
    if (!confirm('Deseja reiniciar a sessão do WhatsApp e gerar um novo QR Code do zero?')) return;
    try {
      setWaStatus('authenticating');
      setQrCode(null);
      setPairingCode(null);
      setWaError(null);
      await fetch('/api/whatsapp/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ forceClean: true })
      });
    } catch (err) {
      console.error(err);
    }
  };

  // Enviar teste imediato
  const sendTestMessage = async () => {
    const targetId = selectedGroup;
    const targetName = manualGroupName.trim();

    if (!targetId && !targetName) {
      alert('Selecione um grupo ou digite o nome do grupo para enviar o teste!');
      return;
    }

    setTestSending(true);
    setTestFeedback(null);
    try {
      const res = await fetch('/api/whatsapp/send-test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetGroupId: targetId,
          targetGroupName: targetName,
          affiliateTag,
          copyStyle,
        })
      });
      const data = await res.json();
      if (data.success) {
        if (data.hasImage) {
          setTestFeedback(`✅ Oferta de teste enviada com FOTO e link curto com sucesso para o grupo "${data.groupName}"! 📸🔗`);
        } else {
          setTestFeedback(`✅ Oferta de teste enviada como TEXTO formatado e link curto com sucesso para o grupo "${data.groupName}"! 📝🔗`);
        }
      } else {
        setTestFeedback(`❌ Erro: ${data.error}`);
      }
    } catch (err) {
      setTestFeedback('❌ Erro ao enviar mensagem de teste.');
    } finally {
      setTestSending(false);
    }
  };

  const startAutoPoster = async () => {
    const targetId = selectedGroup;
    const targetName = manualGroupName.trim();

    if (!targetId && !targetName) {
      alert('Por favor, selecione ou digite o nome do grupo do WhatsApp de destino!');
      return;
    }

    const delays = delaysInput.split(',').map(x => parseInt(x.trim())).filter(x => !isNaN(x) && x > 0);
    const grp = groups.find(g => g.id === targetId);

    try {
      const res = await fetch('/api/whatsapp/autopost/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetGroupId: targetId,
          targetGroupName: targetName || (grp ? grp.name : ''),
          affiliateTag,
          delays,
          copyStyle,
          minDiscount: minAutoDiscount,
          operatingHours: {
            enabled: nightPauseEnabled,
            start: nightStart,
            end: nightEnd,
          },
          antiBot: {
            enabled: true,
            typingSimulation: true,
            jitterSeconds: true,
            spintax: true,
          }
        })
      });
      const data = await res.json();
      if (data.success) {
        setIsAutoPosting(true);
      } else {
        alert(data.error);
      }
    } catch (err) {
      alert('Erro ao iniciar automação.');
    }
  };

  const stopAutoPoster = async () => {
    try {
      await fetch('/api/whatsapp/autopost/stop', { method: 'POST' });
      setIsAutoPosting(false);
      setNextPostTimestamp(null);
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    fetchProducts(selectedCategory);
    checkWaStatus();
    fetchNicheGroups();
    const interval = setInterval(() => {
      checkWaStatus();
      fetchNicheGroups();
    }, 5000);
    return () => clearInterval(interval);
  }, [selectedCategory]);

  useEffect(() => {
    if (!nextPostTimestamp || !isAutoPosting) {
      setCountdown('');
      return;
    }

    const timer = setInterval(() => {
      const diff = nextPostTimestamp - Date.now();
      if (diff <= 0) {
        setCountdown('Disparando agora... 🚀');
      } else {
        const hours = Math.floor(diff / 3600000);
        const mins = Math.floor((diff % 3600000) / 60000);
        const secs = Math.floor((diff % 60000) / 1000);
        if (hours > 0) {
          setCountdown(`${hours}h ${mins.toString().padStart(2, '0')}m ${secs.toString().padStart(2, '0')}s`);
        } else {
          setCountdown(`${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`);
        }
      }
    }, 1000);

    return () => clearInterval(timer);
  }, [nextPostTimestamp, isAutoPosting]);

  const cleanMercadoLivreUrl = (url) => {
    if (!url) return '';
    try {
      const u = new URL(url);
      const pMatch = u.pathname.match(/\/p\/(MLB\d+)/i);
      if (pMatch) return `https://www.mercadolivre.com.br/p/${pMatch[1].toUpperCase()}`;
      const mlbMatch = u.pathname.match(/(MLB-?\d+)/i);
      if (mlbMatch) return `https://produto.mercadolivre.com.br/${mlbMatch[1].toUpperCase()}`;
      return `${u.origin}${u.pathname}`;
    } catch (e) {
      return url.split('?')[0];
    }
  };

  const getAffiliateLink = (originalLink) => {
    const clean = cleanMercadoLivreUrl(originalLink);
    const tag = (affiliateTag && affiliateTag.trim()) ? affiliateTag.trim() : 'givi713407';
    if (tag.startsWith('http')) return tag;
    const separator = clean.includes('?') ? '&' : '?';
    return `${clean}${separator}matt_tool=${encodeURIComponent(tag)}`;
  };

  const parseCouponString = (couponStr) => {
    if (!couponStr || typeof couponStr !== 'string') return null;
    const clean = couponStr.trim();
    if (!clean) return null;

    if (/^[A-Z0-9_-]{3,15}$/i.test(clean) && !/^(de|com|no|off|\d+)$/i.test(clean)) {
      return clean.toUpperCase();
    }

    const codeMatch = clean.match(/cupom(?:\s*:\s*|\s+de\s+|\s+)([A-Z0-9_-]{3,15})/i);
    if (codeMatch && !/^(de|com|no|off|\d+%)$/i.test(codeMatch[1])) {
      return codeMatch[1].toUpperCase();
    }

    const pctMatch = clean.match(/\b([1-5]?\d)%\s*OFF/i);
    if (pctMatch) {
      const pct = parseInt(pctMatch[1], 10);
      if (pct >= 5 && pct <= 50) return `${pct}% OFF`;
    }

    const valMatch = clean.match(/R\$\s*(\d{1,3}(?:,\d{2})?)\s*OFF/i);
    if (valMatch) {
      return `R$ ${valMatch[1]} OFF`;
    }

    return null;
  };

  const generateWhatsAppCopy = (product, style = copyStyle) => {
    const link = getAffiliateLink(product.link);
    const shortTitle = product.title.length > 70 ? product.title.substring(0, 67) + '...' : product.title;
    const oldPriceStr = product.oldPriceFormatted ? `~${product.oldPriceFormatted}~` : `~R$ ${(product.price * 1.35).toFixed(2).replace('.', ',')}~`;
    const discountStr = product.discount || 'SUPER OFERTA';
    const frete = (product.isFreeShipping || product.price >= 79) ? '📦 *Frete Grátis*' : '🚚 *Envio Rápido pelo Mercado Livre*';
    const seloFull = product.isFull ? ' ⚡ *Envio FULL*' : '';

    // Só adiciona caso tenha o nome do cupom em baixo
    const cleanCoupon = parseCouponString(product.coupon);
    const couponLine = cleanCoupon ? `\n🎟️ Cupom: *${cleanCoupon}*` : '';

    if (style === 'achadinho') {
      return `✨ *ACHADINHO DO MERCADO LIVRE!* ✨\n\n😍 *${shortTitle}*\n⭐ Avaliação: ${product.rating || '4.8'}★ ${product.salesCount ? `(${product.salesCount})` : ''}\n\n❌ De: ${oldPriceStr}\n✅ Por apenas: *${product.priceFormatted}* (${discountStr}!)\n${frete}${seloFull}\n\n👇 *Compre antes que acabe o estoque:*\n🔗 ${link}${couponLine}\n\n⚠️ _Valor promocional sujeito a alteração rápida!_`;
    }

    if (style === 'direto') {
      return `🎯 *${discountStr} NO MERCADO LIVRE!* 🎯\n\n🔥 *${shortTitle}*\n\n💰 De: ${oldPriceStr} por *${product.priceFormatted}*\n${frete}${seloFull}\n\n👉 *Link oficial da promoção:*\n🔗 ${link}${couponLine}`;
    }

    return `🚨 *OFERTA RELÂMPAGO NO MERCADO LIVRE!* 🚨\n\n🔥 *${shortTitle}*\n⭐ ${product.salesCount ? `*${product.salesCount}* • ` : ''}Top Avaliado (${product.rating || '4.8'}★)\n\n❌ De: ${oldPriceStr}\n✅ Por apenas: *${product.priceFormatted}* (*${discountStr}*!)\n${frete}${seloFull}\n\n👇 *Aproveite a promoção aqui:*\n🔗 ${link}${couponLine}\n\n⚠️ _Estoque limitado, corre antes que o preço suba!_`;
  };

  const copyToClipboard = (product) => {
    const text = generateWhatsAppCopy(product);
    navigator.clipboard.writeText(text);
    setCopiedId(product.id);
    setTimeout(() => setCopiedId(null), 2500);
  };

  const filteredProducts = useMemo(() => {
    return products.filter(p => {
      const matchesSearch = p.title.toLowerCase().includes(searchQuery.toLowerCase());
      const matchesPrice = p.price <= maxPrice;
      let discountVal = 0;
      if (p.discount && p.discount.includes('%')) {
        discountVal = parseInt(p.discount.replace(/\D/g, '')) || 0;
      }
      return matchesSearch && matchesPrice && discountVal >= minDiscount;
    });
  }, [products, searchQuery, minDiscount, maxPrice]);

  return (
    <div className="app-layout">
      {/* NAVBAR */}
      <header className="navbar">
        <div className="brand-section">
          <div className="brand-badge">AFILIADOS PRO</div>
          <div>
            <h1 className="brand-title">RADAR DE OFERTAS & ACHADINHOS</h1>
            <span className="brand-subtitle">Mercado Livre Brasil • Automação com Delays Humanizados</span>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, background: '#1f2937', padding: 4, borderRadius: 8 }}>
          <button
            onClick={() => setActiveTab('radar')}
            style={{
              background: activeTab === 'radar' ? '#ffe600' : 'transparent',
              color: activeTab === 'radar' ? '#000' : '#9ca3af',
              fontWeight: 800,
              fontSize: 13,
              border: 'none',
              padding: '6px 14px',
              borderRadius: 6,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 6
            }}
          >
            <Zap size={16} /> Radar de Ofertas
          </button>

          <button
            onClick={() => setActiveTab('automacao')}
            style={{
              background: activeTab === 'automacao' ? '#25D366' : 'transparent',
              color: activeTab === 'automacao' ? '#fff' : '#9ca3af',
              fontWeight: 800,
              fontSize: 13,
              border: 'none',
              padding: '6px 14px',
              borderRadius: 6,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 6
            }}
          >
            <Bot size={16} /> Robô WhatsApp {isAutoPosting && '🟢 Ativo'}
          </button>

          <button
            onClick={() => { setActiveTab('grupos'); fetchNicheGroups(); if (waStatus === 'ready' && groups.length === 0) fetchGroups(false); }}
            style={{
              background: activeTab === 'grupos' ? '#8b5cf6' : 'transparent',
              color: activeTab === 'grupos' ? '#fff' : '#9ca3af',
              fontWeight: 800,
              fontSize: 13,
              border: 'none',
              padding: '6px 14px',
              borderRadius: 6,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 6
            }}
          >
            <Sliders size={16} /> Grupos & Nichos {nicheGroups.filter(g => g.enabled).length > 0 && `(${nicheGroups.filter(g => g.enabled).length})`}
          </button>
        </div>

        <div className="header-stats">
          <div className="stat-chip live">
            <span className="pulse-dot"></span>
            <span>{isAutoPosting ? 'Automação Ativa' : 'Painel Pronto'}</span>
          </div>
        </div>
      </header>

      {/* ABA 1: RADAR DE OFERTAS */}
      {activeTab === 'radar' && (
        <>
          <section style={{ background: '#111827', borderBottom: '1px solid #1f2937', padding: '12px 24px' }}>
            <div style={{ maxWidth: 1400, margin: '0 auto', display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#f59e0b', fontSize: 13, fontWeight: 700 }}>
                <Tag size={18} />
                <span>Sua Tag/Código de Afiliado ML:</span>
              </div>
              <input
                type="text"
                placeholder="Ex: seu-codigo ou cole o seu link encurtado..."
                value={affiliateTag}
                onChange={(e) => handleTagChange(e.target.value)}
                style={{
                  background: '#1f2937',
                  border: '1px solid #374151',
                  borderRadius: 6,
                  padding: '6px 12px',
                  color: '#fff',
                  fontSize: 13,
                  width: 320,
                  outline: 'none'
                }}
              />

              <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 12, color: '#9ca3af', fontWeight: 600 }}>Estilo da Mensagem:</span>
                <select
                  value={copyStyle}
                  onChange={(e) => setCopyStyle(e.target.value)}
                  style={{
                    background: '#1f2937',
                    border: '1px solid #374151',
                    borderRadius: 6,
                    padding: '6px 10px',
                    color: '#ffe600',
                    fontWeight: 700,
                    fontSize: 12,
                    cursor: 'pointer'
                  }}
                >
                  <option value="urgencia">🚨 Oferta Relâmpago (Urgência)</option>
                  <option value="achadinho">✨ Achadinho (Curiosidade)</option>
                  <option value="direto">🎯 Direto ao Ponto (Desconto Puro)</option>
                </select>
              </div>
            </div>
          </section>

          <section className="hero-controls">
            <div className="controls-row">
              <div className="search-box">
                <Search className="search-icon" size={18} />
                <input
                  type="text"
                  className="search-input"
                  placeholder="Buscar ofertas reais (ex: air fryer, fone bluetooth, robô aspirador, teclado)..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>

              <div className="filter-toggle-btn" title="Filtrar por desconto mínimo">
                <Percent size={16} />
                <span>Desconto mín:</span>
                <select
                  value={minDiscount}
                  onChange={(e) => setMinDiscount(Number(e.target.value))}
                  style={{ background: 'transparent', color: '#fff', border: 'none', fontWeight: 'bold', outline: 'none', cursor: 'pointer' }}
                >
                  <option value="0" style={{ background: '#0f172a' }}>Todos os descontos</option>
                  <option value="20" style={{ background: '#0f172a' }}>≥ 20% OFF</option>
                  <option value="35" style={{ background: '#0f172a' }}>≥ 35% OFF (Forte)</option>
                  <option value="50" style={{ background: '#0f172a' }}>≥ 50% OFF (Metade do Preço!)</option>
                </select>
              </div>

              <div className="filter-toggle-btn" title="Preço Máximo">
                <span>Preço até:</span>
                <select
                  value={maxPrice}
                  onChange={(e) => setMaxPrice(Number(e.target.value))}
                  style={{ background: 'transparent', color: '#fff', border: 'none', fontWeight: 'bold', outline: 'none', cursor: 'pointer' }}
                >
                  <option value="10000" style={{ background: '#0f172a' }}>Sem limite</option>
                  <option value="150" style={{ background: '#0f172a' }}>Até R$ 150 (Ideal p/ Grupos)</option>
                  <option value="300" style={{ background: '#0f172a' }}>Até R$ 300</option>
                  <option value="800" style={{ background: '#0f172a' }}>Até R$ 800</option>
                </select>
              </div>

              <button
                className="filter-toggle-btn"
                onClick={() => fetchProducts(selectedCategory, true)}
                title="Recarregar ofertas do Mercado Livre agora"
                disabled={loading}
              >
                <RefreshCw size={16} className={loading ? 'spin' : ''} /> {loading ? 'Atualizando...' : 'Atualizar Ofertas'}
              </button>
            </div>

            <div className="categories-bar">
              {CATEGORIES.map(cat => (
                <button
                  key={cat.id}
                  className={`category-chip ${selectedCategory === cat.id ? 'active' : ''}`}
                  onClick={() => setSelectedCategory(cat.id)}
                >
                  {cat.name}
                </button>
              ))}
            </div>
          </section>

          <main className="products-container">
            {loading ? (
              <div className="loading-box">
                <div className="spinner-lg"></div>
                <p>Garimpando as melhores ofertas reais do Mercado Livre em tempo real...</p>
              </div>
            ) : filteredProducts.length === 0 ? (
              <div className="loading-box">
                <p>Nenhuma oferta encontrada para os filtros selecionados.</p>
              </div>
            ) : (
              <div className="products-grid">
                {filteredProducts.map((p) => {
                  const isCopied = copiedId === p.id;

                  return (
                    <div className="product-card" key={p.id}>
                      <div className="card-top">
                        <span className="rank-badge" style={{ background: '#e11d48', color: '#fff', borderColor: '#f43f5e' }}>
                          {p.discount}
                        </span>
                        {p.isFull && (
                          <span style={{ position: 'absolute', top: 10, right: 10, background: '#ffe600', color: '#000', fontSize: 10, fontWeight: 900, padding: '2px 6px', borderRadius: 4 }}>
                            ⚡ FULL
                          </span>
                        )}
                        <img src={p.img} alt={p.title} loading="lazy" />
                      </div>

                      <div className="card-body">
                        <h2 className="product-title" title={p.title}>{p.title}</h2>

                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--text-muted)' }}>
                          <span>⭐ {p.rating || '4.8'}</span>
                          {p.salesCount && <span>• {p.salesCount}</span>}
                          {p.isFreeShipping && <span style={{ color: '#10b981', fontWeight: 600 }}>• Frete Grátis</span>}
                        </div>

                        <div className="price-row">
                          <div>
                            {p.oldPriceFormatted && (
                              <div style={{ fontSize: 12, color: 'var(--text-dim)', textDecoration: 'line-through' }}>
                                De: {p.oldPriceFormatted}
                              </div>
                            )}
                            <span className="price-ml" style={{ color: '#10b981' }}>{p.priceFormatted}</span>
                          </div>
                          <span style={{ fontSize: 11, background: 'rgba(244, 63, 94, 0.15)', color: '#fb7185', padding: '3px 8px', borderRadius: 4, fontWeight: 800 }}>
                            {p.discount}
                          </span>
                        </div>

                        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 10 }}>
                          <button
                            onClick={() => copyToClipboard(p)}
                            style={{
                              background: isCopied ? '#10b981' : '#ffe600',
                              color: isCopied ? '#fff' : '#000',
                              fontWeight: 800,
                              fontSize: 12,
                              padding: '10px 12px',
                              borderRadius: 8,
                              border: 'none',
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: 6,
                              transition: 'all 0.2s ease',
                              boxShadow: '0 2px 8px rgba(0,0,0,0.3)'
                            }}
                          >
                            {isCopied ? <Check size={16} /> : <Copy size={16} />}
                            {isCopied ? 'MENSAGEM COPIADA! ✅' : 'COPIAR ANÚNCIO P/ WHATSAPP'}
                          </button>

                          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                            <button
                              onClick={() => {
                                const text = generateWhatsAppCopy(p);
                                window.open(`https://web.whatsapp.com/send?text=${encodeURIComponent(text)}`, '_blank');
                              }}
                              style={{
                                background: '#25D366',
                                color: '#fff',
                                fontWeight: 700,
                                fontSize: 11,
                                padding: '8px',
                                borderRadius: 6,
                                border: 'none',
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                gap: 4
                              }}
                            >
                              <MessageCircle size={14} /> Abrir no Zap
                            </button>

                            <button
                              onClick={() => setPreviewProduct(p)}
                              style={{
                                background: '#1f2937',
                                color: '#9ca3af',
                                fontWeight: 600,
                                fontSize: 11,
                                padding: '8px',
                                borderRadius: 6,
                                border: '1px solid #374151',
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                gap: 4
                              }}
                            >
                              <Eye size={14} /> Ver Prévia
                            </button>
                          </div>

                          <a
                            href={p.link}
                            target="_blank"
                            rel="noreferrer"
                            style={{
                              textAlign: 'center',
                              fontSize: 11,
                              color: '#60a5fa',
                              textDecoration: 'none',
                              paddingTop: 4
                            }}
                          >
                            Ver anúncio no Mercado Livre ↗
                          </a>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </main>
        </>
      )}

      {/* ABA 2: ROBÔ DE AUTOMAÇÃO WHATSAPP */}
      {activeTab === 'automacao' && (
        <main style={{ maxWidth: 1200, margin: '0 auto', padding: '30px 24px', width: '100%' }}>
          
          <div style={{ background: '#111827', border: '1px solid #1f2937', borderRadius: 14, padding: 24, marginBottom: 24 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 16 }}>
              <div>
                <h2 style={{ fontSize: 22, fontWeight: 800, color: '#fff', display: 'flex', alignItems: 'center', gap: 10 }}>
                  <Bot size={28} color="#25D366" /> Robô Disparador de Ofertas (WhatsApp)
                </h2>
                <p style={{ color: '#9ca3af', fontSize: 13, marginTop: 4 }}>
                  Postagem 100% automática no seu grupo com <strong>delays aleatórios anti-ban</strong> (3, 5, 7, 9, 12, 15, 25 min).
                </p>
              </div>

              <div>
                {waStatus === 'ready' ? (
                  <div style={{ background: 'rgba(16, 185, 129, 0.15)', border: '1px solid #10b981', color: '#10b981', padding: '8px 16px', borderRadius: 20, fontWeight: 700, fontSize: 13, display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span className="pulse-dot"></span> WhatsApp Conectado & Pronto
                  </div>
                ) : waStatus === 'code_ready' ? (
                  <div style={{ background: 'rgba(37, 211, 102, 0.15)', border: '1px solid #25D366', color: '#25D366', padding: '8px 16px', borderRadius: 20, fontWeight: 700, fontSize: 13, display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Smartphone size={16} /> Digite o Código no Celular
                  </div>
                ) : waStatus === 'qr_ready' ? (
                  <div style={{ background: 'rgba(245, 158, 11, 0.15)', border: '1px solid #f59e0b', color: '#f59e0b', padding: '8px 16px', borderRadius: 20, fontWeight: 700, fontSize: 13, display: 'flex', alignItems: 'center', gap: 8 }}>
                    <QrCode size={16} /> Escaneie o QR Code Abaixo
                  </div>
                ) : waStatus === 'authenticating' ? (
                  <div style={{ color: '#ffe600', fontSize: 13, display: 'flex', alignItems: 'center', gap: 8, background: 'rgba(255, 230, 0, 0.1)', padding: '8px 16px', borderRadius: 20, border: '1px solid rgba(255, 230, 0, 0.3)', fontWeight: 600 }}>
                    <div className="spinner-lg" style={{ width: 14, height: 14, borderWidth: 2 }}></div>
                    <span>Conectando e sincronizando...</span>
                  </div>
                ) : (
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      onClick={() => { setConnectMethod('qr'); connectWhatsApp(null); }}
                      style={{
                        background: '#25D366',
                        color: '#fff',
                        fontWeight: 800,
                        fontSize: 13,
                        padding: '10px 16px',
                        borderRadius: 8,
                        border: 'none',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6
                      }}
                    >
                      <QrCode size={16} /> Gerar QR Code
                    </button>
                    <button
                      onClick={() => setConnectMethod('phone')}
                      style={{
                        background: '#1f2937',
                        color: '#60a5fa',
                        fontWeight: 700,
                        fontSize: 13,
                        padding: '10px 16px',
                        borderRadius: 8,
                        border: '1px solid #374151',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6
                      }}
                    >
                      <Smartphone size={16} /> Conectar com Número
                    </button>
                  </div>
                )}
              </div>
            </div>

            {waStatus !== 'ready' && (
              <div style={{ marginTop: 20, background: '#0c1317', border: '1px solid #1f2937', borderRadius: 12, padding: 20 }}>
                {waError && (
                  <div style={{ background: 'rgba(239, 68, 68, 0.12)', border: '1px solid rgba(239, 68, 68, 0.4)', borderRadius: 8, padding: '12px 16px', marginBottom: 16, color: '#fca5a5', fontSize: 13, display: 'flex', alignItems: 'center', gap: 10 }}>
                    <AlertTriangle size={18} style={{ flexShrink: 0, color: '#ef4444' }} />
                    <span style={{ flex: 1, lineHeight: 1.5 }}>{waError}</span>
                  </div>
                )}

                {/* Abas de Escolha: QR Code ou Telefone */}
                <div style={{ display: 'flex', gap: 10, borderBottom: '1px solid #1f2937', paddingBottom: 14, marginBottom: 18, justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', gap: 10 }}>
                    <button
                      onClick={() => { setConnectMethod('qr'); if (waStatus !== 'qr_ready') connectWhatsApp(null); }}
                      style={{
                        background: connectMethod === 'qr' ? 'rgba(37, 211, 102, 0.15)' : 'transparent',
                        color: connectMethod === 'qr' ? '#25D366' : '#9ca3af',
                        border: connectMethod === 'qr' ? '1px solid #25D366' : '1px solid transparent',
                        padding: '8px 16px',
                        borderRadius: 8,
                        fontWeight: 700,
                        fontSize: 13,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8
                      }}
                    >
                      <QrCode size={16} /> 1. Conectar com QR Code (Câmera)
                    </button>
                    <button
                      onClick={() => setConnectMethod('phone')}
                      style={{
                        background: connectMethod === 'phone' ? 'rgba(96, 165, 250, 0.15)' : 'transparent',
                        color: connectMethod === 'phone' ? '#60a5fa' : '#9ca3af',
                        border: connectMethod === 'phone' ? '1px solid #60a5fa' : '1px solid transparent',
                        padding: '8px 16px',
                        borderRadius: 8,
                        fontWeight: 700,
                        fontSize: 13,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8
                      }}
                    >
                      <Smartphone size={16} /> 2. Conectar com Número (Código 8 Dígitos)
                    </button>
                  </div>
                  <button
                    onClick={resetWhatsApp}
                    style={{
                      background: 'transparent',
                      color: '#9ca3af',
                      border: '1px solid #374151',
                      padding: '6px 12px',
                      borderRadius: 6,
                      fontSize: 12,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6
                    }}
                  >
                    <RefreshCw size={12} /> Limpar Cache / Reiniciar
                  </button>
                </div>

                {/* MÉTODO 1: QR CODE */}
                {connectMethod === 'qr' && (
                  <div>
                    {qrCode ? (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 24, flexWrap: 'wrap' }}>
                        <img src={qrCode} alt="WhatsApp QR Code" style={{ width: 220, height: 220, borderRadius: 8, background: '#fff', padding: 8 }} />
                        <div style={{ flex: 1, minWidth: 260 }}>
                          <h4 style={{ fontSize: 16, color: '#25D366', fontWeight: 800, marginBottom: 8 }}>Escaneie com a câmera do WhatsApp:</h4>
                          <ol style={{ color: '#e5e7eb', fontSize: 13, lineHeight: 1.8, paddingLeft: 20, margin: 0 }}>
                            <li>Abra o <strong>WhatsApp</strong> no celular</li>
                            <li>Toque em <strong>Mais opções (três pontinhos)</strong> ou <strong>Configurações</strong></li>
                            <li>Selecione <strong>Aparelhos conectados</strong> &gt; <strong>Conectar um aparelho</strong></li>
                            <li>Aponte a câmera para o QR Code ao lado</li>
                          </ol>
                          <button
                            onClick={() => connectWhatsApp(null)}
                            style={{ marginTop: 14, background: '#1f2937', color: '#e5e7eb', border: '1px solid #374151', padding: '6px 12px', borderRadius: 6, fontSize: 12, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6 }}
                          >
                            <RefreshCw size={12} /> Gerar Novo QR Code
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div style={{ textAlign: 'center', padding: '24px 0' }}>
                        <p style={{ color: '#9ca3af', fontSize: 14, marginBottom: 12 }}>Clique no botão abaixo para gerar o QR Code de conexão:</p>
                        <button
                          onClick={() => connectWhatsApp(null)}
                          style={{ background: '#25D366', color: '#fff', border: 'none', padding: '10px 20px', borderRadius: 8, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 8 }}
                        >
                          <QrCode size={16} /> Gerar QR Code Agora
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* MÉTODO 2: PAIRING CODE POR NÚMERO */}
                {connectMethod === 'phone' && (
                  <div>
                    {pairingCode ? (
                      <div style={{ background: '#111827', border: '1px solid #25D366', borderRadius: 10, padding: 20, textAlign: 'center' }}>
                        <p style={{ color: '#9ca3af', fontSize: 13, marginBottom: 8 }}>Código gerado com sucesso! Digite no seu celular:</p>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 12, margin: '14px 0' }}>
                          <span style={{ fontSize: 32, fontWeight: 900, letterSpacing: '4px', color: '#25D366', background: '#030712', padding: '10px 24px', borderRadius: 10, border: '2px dashed #25D366', fontFamily: 'monospace' }}>
                            {pairingCode}
                          </span>
                          <button
                            onClick={() => {
                              navigator.clipboard.writeText(pairingCode.replace(/[^A-Za-z0-9]/g, '') || pairingCode);
                              setCopiedCode(true);
                              setTimeout(() => setCopiedCode(false), 3000);
                            }}
                            style={{ background: copiedCode ? '#10b981' : '#374151', color: '#fff', border: 'none', padding: '12px 18px', borderRadius: 8, cursor: 'pointer', fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}
                          >
                            {copiedCode ? <Check size={16} /> : <Copy size={16} />}
                            {copiedCode ? 'Copiado!' : 'Copiar'}
                          </button>
                        </div>
                        <div style={{ textAlign: 'left', background: '#1f2937', borderRadius: 8, padding: 14, marginTop: 14, color: '#e5e7eb', fontSize: 13, lineHeight: 1.8 }}>
                          <strong>Como ativar no celular:</strong>
                          <ol style={{ paddingLeft: 20, margin: '6px 0 0 0' }}>
                            <li>Abra o <strong>WhatsApp</strong> no seu celular</li>
                            <li>Toque em <strong>Aparelhos conectados</strong> &gt; <strong>Conectar um aparelho</strong></li>
                            <li>Na parte inferior da tela, toque em <strong>"Conectar com número de telefone"</strong></li>
                            <li>Digite o código de 8 dígitos acima. A conexão será iniciada imediatamente!</li>
                          </ol>
                        </div>
                      </div>
                    ) : (
                      <div style={{ maxWidth: 440 }}>
                        <p style={{ color: '#e5e7eb', fontSize: 14, marginBottom: 12, fontWeight: 600 }}>
                          Digite seu número do WhatsApp com DDD:
                        </p>
                        <div style={{ display: 'flex', gap: 10 }}>
                          <input
                            type="text"
                            placeholder="Ex: 11999998888 ou 5511999998888"
                            value={phoneInput}
                            onChange={(e) => setPhoneInput(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && phoneInput.trim()) {
                                connectWhatsApp(phoneInput.trim());
                              }
                            }}
                            style={{ flex: 1, background: '#111827', border: '1px solid #374151', borderRadius: 8, padding: '10px 14px', color: '#fff', fontSize: 14, outline: 'none' }}
                          />
                          <button
                            onClick={() => {
                              if (!phoneInput.trim()) {
                                alert('Digite seu número com DDD (ex: 11999998888)!');
                                return;
                              }
                              connectWhatsApp(phoneInput.trim());
                            }}
                            disabled={waStatus === 'authenticating'}
                            style={{ background: '#25D366', color: '#fff', border: 'none', padding: '10px 18px', borderRadius: 8, fontWeight: 700, fontSize: 13, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}
                          >
                            <Smartphone size={16} />
                            {waStatus === 'authenticating' ? 'Gerando Código...' : 'Gerar Código'}
                          </button>
                        </div>
                        <p style={{ color: '#9ca3af', fontSize: 12, marginTop: 8 }}>
                          💡 O robô solicitará à Meta um código oficial de 8 dígitos que você digita no seu celular.
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 20, marginBottom: 24 }}>
            
            {/* CONFIGURAÇÃO DO GRUPO */}
            <div style={{ background: '#111827', border: '1px solid #1f2937', borderRadius: 14, padding: 20 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                <h3 style={{ fontSize: 16, fontWeight: 800, color: '#ffe600', display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Sliders size={18} /> Grupo de Destino
                </h3>
                {waStatus === 'ready' && (
                  <button
                    onClick={() => fetchGroups(true)}
                    disabled={loadingGroups}
                    style={{ background: 'transparent', border: '1px solid #374151', color: '#9ca3af', fontSize: 11, padding: '4px 8px', borderRadius: 4, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4 }}
                  >
                    <RefreshCw size={12} className={loadingGroups ? 'spin' : ''} />
                    {loadingGroups ? 'Buscando...' : 'Atualizar Lista'}
                  </button>
                )}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                {/* SELETOR DE GRUPOS */}
                <div>
                  <label style={{ fontSize: 12, fontWeight: 700, color: '#9ca3af', display: 'block', marginBottom: 6 }}>
                    1. Selecione o grupo detectado {groups.length > 0 ? `(${groups.length} grupos encontrados)` : ''}:
                  </label>
                  {groups.length > 0 ? (
                    <>
                      <select
                        value={selectedGroup}
                        onChange={(e) => {
                          const val = e.target.value;
                          const found = groups.find(g => g.id === val);
                          const name = found ? found.name : '';
                          updateTargetGroup(val, name);
                        }}
                        style={{ width: '100%', background: '#1f2937', border: '1px solid #374151', color: '#fff', borderRadius: 8, padding: '10px 12px', fontWeight: 700, fontSize: 13, outline: 'none' }}
                      >
                        <option value="">-- Selecione o grupo ({groups.length} disponíveis) --</option>
                        {groups.map(g => (
                          <option key={g.id} value={g.id}>
                            {g.id === DEFAULT_GROUP_ID || (g.name && g.name.includes('GARIMPO')) ? `⭐ ${g.name} (GRUPO OFICIAL PRINCIPAL)` : g.name}
                          </option>
                        ))}
                      </select>
                      {manualGroupName && (
                        <div style={{ marginTop: 8, padding: '8px 12px', background: manualGroupName.includes('GARIMPO') ? 'rgba(16, 185, 129, 0.12)' : 'rgba(59, 130, 246, 0.1)', border: manualGroupName.includes('GARIMPO') ? '1px solid #10b981' : '1px solid #3b82f6', borderRadius: 6, display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12 }}>
                          <span style={{ color: manualGroupName.includes('GARIMPO') ? '#6ee7b7' : '#93c5fd' }}>
                            {manualGroupName.includes('GARIMPO') ? '⭐ Grupo Oficial Fixo: ' : '🎯 Grupo Ativo: '}
                            <strong style={{ color: '#fff' }}>{manualGroupName}</strong>
                          </span>
                          {isAutoPosting && (
                            <span style={{ color: '#10b981', fontWeight: 800, fontSize: 11, display: 'flex', alignItems: 'center', gap: 4 }}>
                              <span className="pulse-dot" style={{ width: 6, height: 6 }}></span> Disparando aqui
                            </span>
                          )}
                        </div>
                      )}
                    </>
                  ) : (
                    <div style={{ color: loadingGroups ? '#ffe600' : '#9ca3af', fontSize: 12, background: '#1f2937', padding: '12px', borderRadius: 6, display: 'flex', alignItems: 'center', gap: 8 }}>
                      {loadingGroups ? (
                        <>
                          <div className="spinner-lg" style={{ width: 14, height: 14, borderWidth: 2 }}></div>
                          <span>Sincronizando conversas com seu celular... aguarde 5 a 10s.</span>
                        </>
                      ) : waStatus === 'ready' ? (
                        <span>Carregando grupos... Se demorar, clique em <strong>Atualizar Lista</strong> acima ou digite o nome no campo 2 abaixo! ⬇️</span>
                      ) : (
                        <span>Conecte o WhatsApp escaneando o QR Code para listar seus grupos.</span>
                      )}
                    </div>
                  )}
                </div>

                {/* DIGITAÇÃO MANUAL DO NOME OU LINK DO GRUPO */}
                <div>
                  <label style={{ fontSize: 12, fontWeight: 700, color: '#9ca3af', display: 'block', marginBottom: 6 }}>
                    2. Ou digite o nome / cole o Link de Convite do grupo:
                  </label>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input
                      type="text"
                      value={manualGroupName}
                      onChange={(e) => {
                        setManualGroupName(e.target.value);
                        setGroupFeedback(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleFindGroup();
                      }}
                      placeholder="Nome do grupo OU link https://chat.whatsapp.com/..."
                      style={{ flex: 1, background: '#1f2937', border: '1px solid #374151', color: '#60a5fa', borderRadius: 8, padding: '10px 12px', fontWeight: 700, fontSize: 13, outline: 'none' }}
                    />
                    <button
                      onClick={handleFindGroup}
                      disabled={searchingGroup || waStatus !== 'ready'}
                      style={{
                        background: waStatus === 'ready' ? '#3b82f6' : '#374151',
                        color: '#fff',
                        border: 'none',
                        borderRadius: 8,
                        padding: '0 14px',
                        fontWeight: 700,
                        fontSize: 12,
                        cursor: waStatus === 'ready' ? 'pointer' : 'not-allowed',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        whiteSpace: 'nowrap'
                      }}
                    >
                      <Search size={14} className={searchingGroup ? 'spin' : ''} />
                      {searchingGroup ? 'Buscando...' : 'Localizar'}
                    </button>
                  </div>

                  {groupFeedback && (
                    <div style={{
                      marginTop: 8,
                      padding: '8px 12px',
                      borderRadius: 6,
                      fontSize: 12,
                      fontWeight: 600,
                      background: groupFeedback.type === 'success' ? 'rgba(16, 185, 129, 0.15)' : 'rgba(239, 68, 68, 0.15)',
                      border: groupFeedback.type === 'success' ? '1px solid #10b981' : '1px solid #ef4444',
                      color: groupFeedback.type === 'success' ? '#10b981' : '#f87171'
                    }}>
                      {groupFeedback.text}
                    </div>
                  )}

                  <div style={{ background: '#1f2937', border: '1px dashed #374151', borderRadius: 6, padding: '8px 10px', marginTop: 8 }}>
                    <span style={{ fontSize: 11, color: '#9ca3af', display: 'block', lineHeight: 1.4 }}>
                      💡 <strong>DICA IMPORTANTE:</strong> Se você criou o grupo recentemente no seu celular e ele ainda está sem membros/sem mensagens, o WhatsApp Web ainda não o sincronizou. <strong>Envie qualquer mensagem nele pelo celular (ex: "oi")</strong> para ele subir no topo, ou <strong>cole aqui o Link de Convite do grupo</strong> e clique em <em>Localizar</em>!
                    </span>
                  </div>
                </div>

                <div>
                  <label style={{ fontSize: 12, fontWeight: 700, color: '#9ca3af', display: 'block', marginBottom: 6 }}>
                    Intervalos entre Envios (Minutos):
                  </label>
                  <input
                    type="text"
                    value={delaysInput}
                    onChange={(e) => setDelaysInput(e.target.value)}
                    placeholder="3, 5, 7, 9, 12, 15, 25"
                    style={{ width: '100%', background: '#1f2937', border: '1px solid #374151', color: '#ffe600', borderRadius: 8, padding: '8px 12px', fontWeight: 700, fontSize: 13, outline: 'none' }}
                  />
                </div>

                {/* HORÁRIO DE FUNCIONAMENTO (PAUSA NOTURNA) */}
                <div style={{ background: '#1f2937', borderRadius: 10, padding: 14, border: '1px solid #374151' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                    <span style={{ fontSize: 13, fontWeight: 700, color: '#f3f4f6', display: 'flex', alignItems: 'center', gap: 6 }}>
                      <Moon size={15} color="#a78bfa" /> Pausa Noturna Automática
                    </span>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 12, color: nightPauseEnabled ? '#10b981' : '#9ca3af' }}>
                      <input
                        type="checkbox"
                        checked={nightPauseEnabled}
                        onChange={(e) => {
                          const val = e.target.checked;
                          setNightPauseEnabled(val);
                          updateOperatingHoursConfig(val, nightStart, nightEnd);
                        }}
                        style={{ cursor: 'pointer' }}
                      />
                      <strong>{nightPauseEnabled ? 'Ativada' : 'Desativada'}</strong>
                    </label>
                  </div>

                  {nightPauseEnabled ? (
                    <div>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 8 }}>
                        <div>
                          <label style={{ fontSize: 11, color: '#9ca3af', display: 'block', marginBottom: 4 }}>
                            🌙 Pausar à noite:
                          </label>
                          <input
                            type="time"
                            value={nightEnd}
                            onChange={(e) => {
                              const val = e.target.value;
                              setNightEnd(val);
                              updateOperatingHoursConfig(nightPauseEnabled, nightStart, val);
                            }}
                            style={{ width: '100%', background: '#111827', border: '1px solid #4b5563', color: '#ffe600', borderRadius: 6, padding: '6px 10px', fontSize: 12, fontWeight: 700 }}
                          />
                        </div>
                        <div>
                          <label style={{ fontSize: 11, color: '#9ca3af', display: 'block', marginBottom: 4 }}>
                            ☀️ Retomar pela manhã:
                          </label>
                          <input
                            type="time"
                            value={nightStart}
                            onChange={(e) => {
                              const val = e.target.value;
                              setNightStart(val);
                              updateOperatingHoursConfig(nightPauseEnabled, val, nightEnd);
                            }}
                            style={{ width: '100%', background: '#111827', border: '1px solid #4b5563', color: '#ffe600', borderRadius: 6, padding: '6px 10px', fontSize: 12, fontWeight: 700 }}
                          />
                        </div>
                      </div>
                      <span style={{ fontSize: 11, color: '#9ca3af', display: 'block', lineHeight: 1.3 }}>
                        💤 O robô suspende envios às <strong>{nightEnd}</strong> e volta a postar sozinho às <strong>{nightStart}</strong> sem incomodar o grupo na madrugada.
                      </span>
                    </div>
                  ) : (
                    <span style={{ fontSize: 11, color: '#f59e0b', display: 'block' }}>
                      ⚠️ O robô funcionará 24h sem interrupção.
                    </span>
                  )}
                </div>

                {/* BOTÃO DE ENVIAR TESTE */}
                <div style={{ paddingTop: 8, borderTop: '1px dashed #374151' }}>
                  <button
                    onClick={sendTestMessage}
                    disabled={testSending || waStatus !== 'ready'}
                    style={{
                      width: '100%',
                      background: '#1e293b',
                      border: '1px solid #3b82f6',
                      color: '#60a5fa',
                      padding: '10px',
                      borderRadius: 8,
                      fontWeight: 700,
                      fontSize: 12,
                      cursor: waStatus === 'ready' ? 'pointer' : 'not-allowed',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 6
                    }}
                  >
                    <Send size={14} />
                    {testSending ? 'Enviando teste...' : '📲 Enviar 1 Oferta de Teste Agora'}
                  </button>

                  {testFeedback && (
                    <div style={{ marginTop: 8, fontSize: 12, padding: '6px 10px', borderRadius: 6, background: testFeedback.includes('✅') ? 'rgba(16, 185, 129, 0.15)' : 'rgba(239, 68, 68, 0.15)', color: testFeedback.includes('✅') ? '#6ee7b7' : '#fca5a5' }}>
                      {testFeedback}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* STATUS E CONTROLE EM TEMPO REAL */}
            <div style={{ background: '#111827', border: '1px solid #1f2937', borderRadius: 14, padding: 20, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
              <div>
                <h3 style={{ fontSize: 16, fontWeight: 800, color: '#10b981', display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16 }}>
                  <Radio size={18} /> Central de Controle do Robô
                </h3>

                {/* BLINDAGEM ANTI-BOT */}
                <div style={{ background: 'rgba(16, 185, 129, 0.08)', border: '1px solid rgba(16, 185, 129, 0.25)', borderRadius: 10, padding: 14, marginBottom: 16 }}>
                  <div style={{ fontSize: 12, fontWeight: 800, color: '#10b981', display: 'flex', alignItems: 'center', gap: 6, marginBottom: 10 }}>
                    <ShieldCheck size={16} /> Blindagem Anti-Bot & Humanização Ativa
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                    <div style={{ fontSize: 11, color: '#d1fae5', display: 'flex', alignItems: 'center', gap: 5 }}>
                      <Check size={13} color="#10b981" /> "Digitando..." real (3 a 6s)
                    </div>
                    <div style={{ fontSize: 11, color: '#d1fae5', display: 'flex', alignItems: 'center', gap: 5 }}>
                      <Check size={13} color="#10b981" /> Spintax (textos únicos)
                    </div>
                    <div style={{ fontSize: 11, color: '#d1fae5', display: 'flex', alignItems: 'center', gap: 5 }}>
                      <Check size={13} color="#10b981" /> Jitter orgânico de segundos
                    </div>
                    <div style={{ fontSize: 11, color: '#d1fae5', display: 'flex', alignItems: 'center', gap: 5 }}>
                      <Check size={13} color="#10b981" /> Leitura prévia (sendSeen)
                    </div>
                  </div>
                </div>

                <div style={{ background: '#1f2937', borderRadius: 10, padding: 16, marginBottom: 16 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                    <span style={{ fontSize: 12, color: '#9ca3af', fontWeight: 600 }}>Status do Robô:</span>
                    <span style={{ fontWeight: 800, fontSize: 13, color: isAutoPosting ? (isNightSleep ? '#a78bfa' : '#10b981') : '#f43f5e' }}>
                      {isAutoPosting ? (isNightSleep ? `🌙 REPOUSO NOTURNO (Dormindo até ${nextWakeFormatted})` : '🟢 ATIVO (Postando no grupo)') : '🔴 PAUSADO'}
                    </span>
                  </div>

                  {isAutoPosting && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: 8, borderTop: '1px solid #374151' }}>
                      <span style={{ fontSize: 12, color: '#9ca3af', fontWeight: 600 }}>
                        {isNightSleep ? 'Despertando em:' : 'Próximo disparo em:'}
                      </span>
                      <span style={{ fontWeight: 900, fontSize: 20, color: isNightSleep ? '#a78bfa' : '#ffe600', fontFamily: 'monospace' }}>
                        {countdown || 'Calculando...'}
                      </span>
                    </div>
                  )}

                  {isAutoPosting && isNightSleep && (
                    <div style={{ background: 'rgba(99, 102, 241, 0.15)', border: '1px solid #6366f1', borderRadius: 8, padding: '10px 14px', marginTop: 12, display: 'flex', alignItems: 'center', gap: 10 }}>
                      <Moon size={20} color="#818cf8" />
                      <div>
                        <div style={{ fontSize: 13, fontWeight: 700, color: '#e0e7ff' }}>Modo Repouso Noturno Ativo 💤</div>
                        <div style={{ fontSize: 11, color: '#c7d2fe', marginTop: 2 }}>
                          Disparos suspensos para respeitar a noite do grupo ({nightEnd} às {nightStart}). O bot acorda e volta a postar automaticamente às <strong>{nextWakeFormatted}</strong>.
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* BOTÕES DE PLAY / STOP */}
              <div style={{ display: 'flex', gap: 10 }}>
                {!isAutoPosting ? (
                  <button
                    onClick={startAutoPoster}
                    disabled={waStatus !== 'ready'}
                    style={{
                      flex: 1,
                      background: waStatus === 'ready' ? '#10b981' : '#374151',
                      color: '#fff',
                      fontWeight: 800,
                      fontSize: 14,
                      padding: '14px',
                      borderRadius: 10,
                      border: 'none',
                      cursor: waStatus === 'ready' ? 'pointer' : 'not-allowed',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 8,
                      boxShadow: waStatus === 'ready' ? '0 4px 16px rgba(16, 185, 129, 0.4)' : 'none'
                    }}
                  >
                    <Play size={18} fill="#fff" /> INICIAR AUTOMAÇÃO NO GRUPO
                  </button>
                ) : (
                  <button
                    onClick={stopAutoPoster}
                    style={{
                      flex: 1,
                      background: '#f43f5e',
                      color: '#fff',
                      fontWeight: 800,
                      fontSize: 14,
                      padding: '14px',
                      borderRadius: 10,
                      border: 'none',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 8,
                      boxShadow: '0 4px 16px rgba(244, 63, 94, 0.4)'
                    }}
                  >
                    <Pause size={18} fill="#fff" /> PAUSAR AUTOMAÇÃO
                  </button>
                )}
              </div>
            </div>

          </div>

          {/* HISTÓRICO DE DISPAROS AO VIVO */}
          <div style={{ background: '#111827', border: '1px solid #1f2937', borderRadius: 14, padding: 20 }}>
            <h3 style={{ fontSize: 16, fontWeight: 800, color: '#fff', display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
              <Clock size={18} color="#60a5fa" /> Histórico de Mensagens Enviadas no Grupo
            </h3>

            {postLogs.length === 0 ? (
              <p style={{ color: '#6b7280', fontSize: 13, padding: '20px 0', textAlign: 'center' }}>
                Nenhuma oferta enviada ainda. Assim que você iniciar a automação ou disparar um teste, os envios aparecerão aqui em tempo real!
              </p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {postLogs.map(log => (
                  <div key={log.id} style={{ background: '#1f2937', padding: '12px 16px', borderRadius: 8, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <CheckCircle2 size={18} color="#10b981" />
                      <div>
                        <div style={{ fontSize: 13, fontWeight: 700, color: '#fff' }}>{log.title}</div>
                        <div style={{ fontSize: 11, color: '#9ca3af' }}>{log.price} • {log.discount}</div>
                      </div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <div style={{ fontSize: 12, fontWeight: 700, color: '#ffe600' }}>{log.time}</div>
                      <div style={{ fontSize: 10, color: '#10b981' }}>{log.status}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

        </main>
      )}

      {/* MODAL DE PRÉVIA DO WHATSAPP */}
      {/* ABA 3: GRUPOS & NICHOS (MULTI-GRUPO INDIVIDUAL) */}
      {activeTab === 'grupos' && (
        <main className="main-container" style={{ maxWidth: 1200, padding: '24px' }}>
          <div style={{ marginBottom: 20, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
            <div>
              <h2 style={{ fontSize: 22, fontWeight: 900, color: '#fff', margin: 0 }}>
                🎯 Grupos & Nichos Individuais
              </h2>
              <p style={{ fontSize: 13, color: '#9ca3af', margin: '4px 0 0' }}>
                Configure grupos separados no WhatsApp com nichos exclusivos (Casa, Pet, Perfumaria, Somente Tênis, Relógios & Cordões, Adidas & Nike Originais) e intervalo próprio para cada um.
              </p>
            </div>
            <button
              onClick={() => fetchGroups(true)}
              disabled={loadingGroups || waStatus !== 'ready'}
              style={{
                background: '#1f2937',
                color: '#e5e7eb',
                border: '1px solid #374151',
                borderRadius: 8,
                padding: '8px 14px',
                fontSize: 12,
                fontWeight: 700,
                cursor: waStatus === 'ready' ? 'pointer' : 'not-allowed',
                display: 'flex',
                alignItems: 'center',
                gap: 6
              }}
            >
              <RefreshCw size={14} /> {loadingGroups ? 'Carregando grupos...' : 'Atualizar Grupos do WhatsApp'}
            </button>
          </div>

          {ngFeedback && (
            <div style={{
              marginBottom: 16,
              padding: '12px 16px',
              borderRadius: 10,
              fontSize: 13,
              fontWeight: 600,
              background: ngFeedback.type === 'success' ? 'rgba(16, 185, 129, 0.15)' : 'rgba(239, 68, 68, 0.15)',
              border: `1px solid ${ngFeedback.type === 'success' ? '#10b981' : '#ef4444'}`,
              color: ngFeedback.type === 'success' ? '#34d399' : '#fca5a5'
            }}>
              {ngFeedback.text}
            </div>
          )}

          {/* FORMULÁRIO ADICIONAR / EDITAR GRUPO */}
          <div style={{ background: '#111827', border: '1px solid #1f2937', borderRadius: 14, padding: 20, marginBottom: 24 }}>
            <div style={{ fontSize: 15, fontWeight: 800, color: '#fff', marginBottom: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>{editingNicheGroupId ? '✏️ Editar Grupo Nichado' : '➕ Adicionar Novo Grupo com Nicho Exclusivo'}</span>
              {editingNicheGroupId && (
                <button
                  onClick={() => { setEditingNicheGroupId(null); setNgSelectedGroupId(''); setNgManualGroupName(''); setNgNiches(['casa']); setNgIntervalMinutes(25); setNgMaxPrice(0); }}
                  style={{ background: 'transparent', border: '1px solid #374151', color: '#9ca3af', borderRadius: 6, padding: '4px 10px', fontSize: 12, cursor: 'pointer' }}
                >
                  Cancelar edição
                </button>
              )}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14, marginBottom: 16 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12, color: '#9ca3af', fontWeight: 700, marginBottom: 6 }}>
                  1. Selecionar Grupo do WhatsApp
                </label>
                <select
                  value={ngSelectedGroupId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setNgSelectedGroupId(id);
                    const found = groups.find(g => g.id === id);
                    if (found) setNgManualGroupName(found.name);
                  }}
                  style={{ width: '100%', padding: '10px 12px', borderRadius: 8, background: '#1f2937', border: '1px solid #374151', color: '#fff', fontSize: 13 }}
                >
                  <option value="">-- Escolha um grupo conectado --</option>
                  {groups.map(g => (
                    <option key={g.id} value={g.id}>{g.name}</option>
                  ))}
                </select>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 12, color: '#9ca3af', fontWeight: 700, marginBottom: 6 }}>
                  Ou digite o Nome exato do Grupo
                </label>
                <input
                  type="text"
                  placeholder="Ex: Achadinhos Pet, Ofertas de Casa..."
                  value={ngManualGroupName}
                  onChange={(e) => setNgManualGroupName(e.target.value)}
                  style={{ width: '100%', padding: '10px 12px', borderRadius: 8, background: '#1f2937', border: '1px solid #374151', color: '#fff', fontSize: 13 }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 12, color: '#9ca3af', fontWeight: 700, marginBottom: 6 }}>
                  Intervalo deste grupo (minutos)
                </label>
                <input
                  type="number"
                  min={3}
                  max={720}
                  value={ngIntervalMinutes}
                  onChange={(e) => setNgIntervalMinutes(e.target.value)}
                  style={{ width: '100%', padding: '10px 12px', borderRadius: 8, background: '#1f2937', border: '1px solid #374151', color: '#fff', fontSize: 13 }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 12, color: '#9ca3af', fontWeight: 700, marginBottom: 6 }}>
                  Preço Máximo (R$ — 0 = sem limite)
                </label>
                <input
                  type="number"
                  min={0}
                  step={10}
                  value={ngMaxPrice}
                  onChange={(e) => setNgMaxPrice(e.target.value)}
                  style={{ width: '100%', padding: '10px 12px', borderRadius: 8, background: '#1f2937', border: '1px solid #374151', color: '#fff', fontSize: 13 }}
                />
              </div>
            </div>

            <div style={{ marginBottom: 16 }}>
              <label style={{ display: 'block', fontSize: 12, color: '#9ca3af', fontWeight: 700, marginBottom: 8 }}>
                2. Escolha o(s) Nicho(s) permitidos neste grupo (trava anti-vazamento ativa):
              </label>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
                {nicheProfiles.map(niche => {
                  const selected = ngNiches.includes(niche.id);
                  return (
                    <button
                      key={niche.id}
                      type="button"
                      onClick={() => toggleNgNiche(niche.id)}
                      style={{
                        textAlign: 'left',
                        padding: '10px 12px',
                        borderRadius: 10,
                        cursor: 'pointer',
                        background: selected ? 'rgba(139, 92, 246, 0.22)' : '#1f2937',
                        border: selected ? '2px solid #8b5cf6' : '1px solid #374151',
                        color: '#fff',
                        transition: 'all 0.15s ease'
                      }}
                    >
                      <div style={{ fontWeight: 800, fontSize: 13, marginBottom: 3, display: 'flex', justifyContent: 'space-between' }}>
                        <span>{niche.name}</span>
                        {selected && <span style={{ color: '#a78bfa' }}>✓</span>}
                      </div>
                      <div style={{ fontSize: 11, color: '#9ca3af', lineHeight: 1.35 }}>{niche.description}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 12, color: '#9ca3af', fontWeight: 700 }}>Estilo de Copy:</span>
                <select
                  value={ngCopyStyle}
                  onChange={(e) => setNgCopyStyle(e.target.value)}
                  style={{ padding: '7px 10px', borderRadius: 8, background: '#1f2937', border: '1px solid #374151', color: '#fff', fontSize: 12 }}
                >
                  <option value="urgencia">🚨 Urgência / Oferta Relâmpago</option>
                  <option value="achadinho">✨ Achadinho / Recomendação</option>
                  <option value="direto">🎯 Direto ao Ponto</option>
                </select>
              </div>

              <button
                onClick={handleSaveNicheGroup}
                disabled={ngSaving}
                style={{
                  background: '#8b5cf6',
                  color: '#fff',
                  border: 'none',
                  borderRadius: 8,
                  padding: '10px 20px',
                  fontWeight: 800,
                  fontSize: 13,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6
                }}
              >
                <CheckCircle2 size={16} /> {ngSaving ? 'Salvando...' : (editingNicheGroupId ? 'Salvar Alterações' : 'Adicionar Grupo à Automação')}
              </button>
            </div>
          </div>

          {/* LISTA DE GRUPOS CONFIGURADOS */}
          <div style={{ background: '#111827', border: '1px solid #1f2937', borderRadius: 14, padding: 20 }}>
            <h3 style={{ fontSize: 15, fontWeight: 800, color: '#fff', margin: '0 0 14px' }}>
              📋 Grupos Nichados Configurados ({nicheGroups.length})
            </h3>

            {nicheGroups.length === 0 ? (
              <div style={{ padding: 28, textAlign: 'center', color: '#9ca3af', fontSize: 13, background: '#0c1317', borderRadius: 10, border: '1px dashed #374151' }}>
                Nenhum grupo nichado adicionado ainda. Escolha um grupo acima, selecione o nicho (ex: Casa, Pet, Perfumaria, Somente Tênis, Relógios & Cordões ou Adidas & Nike Originais) e defina o intervalo dele!
              </div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 14 }}>
                {nicheGroups.map(grp => (
                  <div
                    key={grp.id}
                    style={{
                      background: '#0c1317',
                      border: `1px solid ${grp.enabled ? '#25D366' : '#374151'}`,
                      borderRadius: 12,
                      padding: 16,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 10
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                      <div>
                        <div style={{ fontWeight: 800, fontSize: 15, color: '#fff' }}>{grp.groupName}</div>
                        <div style={{ fontSize: 11, color: '#9ca3af', marginTop: 2 }}>
                          ⏱️ A cada <strong>{grp.intervalMinutes} min</strong>
                          {grp.maxPrice > 0 ? ` • Máx R$ ${grp.maxPrice}` : ''} • 📤 {grp.sentCount || 0} enviados
                        </div>
                      </div>
                      <span style={{
                        fontSize: 11,
                        fontWeight: 800,
                        padding: '3px 8px',
                        borderRadius: 99,
                        background: grp.enabled ? 'rgba(37, 211, 102, 0.18)' : 'rgba(156, 163, 175, 0.15)',
                        color: grp.enabled ? '#4ade80' : '#9ca3af'
                      }}>
                        {grp.enabled ? '🟢 ATIVO' : '⏸️ PAUSADO'}
                      </span>
                    </div>

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {(grp.niches || ['geral']).map(nId => {
                        const prof = nicheProfiles.find(p => p.id === nId);
                        return (
                          <span key={nId} style={{ fontSize: 11, fontWeight: 700, padding: '3px 8px', borderRadius: 6, background: 'rgba(139, 92, 246, 0.2)', color: '#c4b5fd', border: '1px solid rgba(139, 92, 246, 0.4)' }}>
                            {prof ? prof.name : nId}
                          </span>
                        );
                      })}
                    </div>

                    {grp.lastStatus && (
                      <div style={{ fontSize: 11, color: '#d1d5db', background: '#111827', padding: '7px 10px', borderRadius: 6, border: '1px solid #1f2937' }}>
                        {grp.lastStatus}
                      </div>
                    )}

                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
                      <button
                        onClick={() => handleToggleNicheGroup(grp)}
                        style={{
                          flex: 1,
                          padding: '7px 10px',
                          borderRadius: 6,
                          border: 'none',
                          fontWeight: 700,
                          fontSize: 12,
                          cursor: 'pointer',
                          background: grp.enabled ? '#374151' : '#10b981',
                          color: '#fff'
                        }}
                      >
                        {grp.enabled ? '⏸️ Pausar' : '▶️ Ativar'}
                      </button>

                      <button
                        onClick={() => handleTestNicheGroup(grp)}
                        disabled={ngTestingId === grp.id || waStatus !== 'ready'}
                        style={{
                          flex: 1,
                          padding: '7px 10px',
                          borderRadius: 6,
                          border: 'none',
                          fontWeight: 700,
                          fontSize: 12,
                          cursor: waStatus === 'ready' ? 'pointer' : 'not-allowed',
                          background: '#2563eb',
                          color: '#fff'
                        }}
                      >
                        {ngTestingId === grp.id ? 'Enviando...' : '🚀 Testar Nicho'}
                      </button>

                      <button
                        onClick={() => handleEditNicheGroup(grp)}
                        style={{ padding: '7px 10px', borderRadius: 6, border: '1px solid #374151', background: '#1f2937', color: '#e5e7eb', fontWeight: 700, fontSize: 12, cursor: 'pointer' }}
                      >
                        ✏️
                      </button>

                      <button
                        onClick={() => handleDeleteNicheGroup(grp)}
                        style={{ padding: '7px 10px', borderRadius: 6, border: '1px solid #7f1d1d', background: 'rgba(239, 68, 68, 0.15)', color: '#fca5a5', fontWeight: 700, fontSize: 12, cursor: 'pointer' }}
                      >
                        🗑️
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </main>
      )}

      {previewProduct && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          width: '100vw',
          height: '100vh',
          background: 'rgba(0,0,0,0.8)',
          zIndex: 999,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 20
        }}>
          <div style={{
            background: '#0c1317',
            border: '1px solid #1f2937',
            borderRadius: 14,
            maxWidth: 460,
            width: '100%',
            padding: 20,
            boxShadow: '0 10px 40px rgba(0,0,0,0.8)'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#25D366', fontWeight: 800, fontSize: 14 }}>
                <MessageCircle size={18} /> Prévia da Mensagem (WhatsApp)
              </div>
              <button
                onClick={() => setPreviewProduct(null)}
                style={{ background: 'transparent', border: 'none', color: '#9ca3af', fontSize: 18, cursor: 'pointer' }}
              >
                ✕
              </button>
            </div>

            <div style={{
              background: '#005c4b',
              color: '#e9edef',
              padding: 14,
              borderRadius: '8px 8px 0px 8px',
              fontSize: 13,
              lineHeight: 1.6,
              whiteSpace: 'pre-wrap',
              fontFamily: 'system-ui, -apple-system, sans-serif',
              boxShadow: '0 2px 8px rgba(0,0,0,0.4)',
              marginBottom: 16
            }}>
              {generateWhatsAppCopy(previewProduct)}
            </div>

            <div style={{ display: 'flex', gap: 10 }}>
              <button
                onClick={() => {
                  copyToClipboard(previewProduct);
                  setPreviewProduct(null);
                }}
                className="btn-primary"
                style={{ flex: 1, justifyContent: 'center' }}
              >
                <Copy size={16} /> Copiar e Fechar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
