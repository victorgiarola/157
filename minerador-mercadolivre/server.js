process.env.TZ = 'America/Sao_Paulo';

// Prevenir que qualquer erro não tratado derrube o servidor
process.on('uncaughtException', (err) => {
  console.error('⚠️ [Uncaught Exception capturada e protegida]:', err?.message || err);
});

process.on('unhandledRejection', (reason) => {
  const msg = reason?.message || String(reason || '');
  if (msg.includes('EBUSY') && (msg.includes('lockfile') || msg.includes('.wwebjs_auth'))) {
    console.warn('⚠️ [Aviso Windows] Arquivo de trava lockfile em uso temporário pelo navegador. Protegido com sucesso.');
    return;
  }
  console.error('⚠️ [Unhandled Rejection capturada e protegida]:', msg);
});

import express from 'express';
import cors from 'cors';
import axios from 'axios';
import * as cheerio from 'cheerio';
import puppeteer from 'puppeteer';
import pkg from 'whatsapp-web.js';
const { Client, LocalAuth, MessageMedia } = pkg;
import QRCode from 'qrcode';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';
import { execSync } from 'child_process';

const nodeRequire = createRequire(import.meta.url);
const { LoadUtils } = nodeRequire('whatsapp-web.js/src/util/Injected/Utils.js');

// Intercepta e protege o logout do LocalAuth:
// 1. Evita exclusão acidental da pasta .wwebjs_auth/session em desconexões temporárias ou fechamento de abas
// 2. Previne o erro fatal do Windows: "EBUSY: resource busy or locked, unlink ... lockfile"
if (LocalAuth && LocalAuth.prototype) {
  LocalAuth.prototype.logout = async function () {
    console.log('🛡️ [Sessão Protegida] Evento de desconexão/logout interceptado. Credenciais preservadas para reconexão automática e proteção contra EBUSY no Windows.');
    return Promise.resolve();
  };
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = 3001;

app.use(cors());
app.use(express.json());

// ==========================================================
// BLINDAGEM E SEGURANÇA DO PAINEL (HTTP Basic Auth + Anti-Bruteforce)
// ==========================================================
const ADMIN_USER = 'paradises';
const ADMIN_PASS = 'v55940223G@';
const failedAuthAttempts = new Map();

function panelAuthShield(req, res, next) {
  // Libera páginas públicas de convite do WhatsApp (/convite e /grupo)
  if (req.path.startsWith('/convite') || req.path.startsWith('/grupo')) {
    return next();
  }

  const clientIp = req.headers['x-forwarded-for']?.split(',')[0].trim() || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const ipRecord = failedAuthAttempts.get(clientIp);

  // Se o IP excedeu 5 tentativas com erro, bloqueia temporariamente
  if (ipRecord && ipRecord.blockedUntil && ipRecord.blockedUntil > now) {
    const remainingSec = Math.ceil((ipRecord.blockedUntil - now) / 1000);
    console.warn(`🚨 [Blindagem] IP ${clientIp} barrado por força bruta (${remainingSec}s restantes).`);
    res.set('Retry-After', String(remainingSec));
    return res.status(429).send(`🔒 Acesso bloqueado por segurança devido a excesso de tentativas incorretas. Tente novamente em ${remainingSec} segundos.`);
  }

  const authHeader = req.headers['authorization'];
  if (!authHeader || !authHeader.startsWith('Basic ')) {
    res.set('WWW-Authenticate', 'Basic realm="Painel Minerador PRO"');
    return res.status(401).send('🔒 Acesso Restrito ao Painel Minerador PRO. Digite o usuário e senha autorizados.');
  }

  try {
    const base64Credentials = authHeader.split(' ')[1] || '';
    const credentials = Buffer.from(base64Credentials, 'base64').toString('utf8');
    const separatorIdx = credentials.indexOf(':');
    if (separatorIdx !== -1) {
      const user = credentials.substring(0, separatorIdx);
      const pass = credentials.substring(separatorIdx + 1);

      if (user === ADMIN_USER && pass === ADMIN_PASS) {
        if (ipRecord) failedAuthAttempts.delete(clientIp);
        return next();
      }
    }
  } catch (err) {}

  // Registra falha de autenticação
  const attempts = (ipRecord?.count || 0) + 1;
  if (attempts >= 5) {
    failedAuthAttempts.set(clientIp, { count: attempts, blockedUntil: now + 15 * 60 * 1000 });
    console.warn(`🚨 [Blindagem] IP ${clientIp} bloqueado por 15 minutos após 5 erros de login.`);
    return res.status(429).send('🔒 Acesso bloqueado por segurança após 5 tentativas incorretas. Aguarde 15 minutos.');
  } else {
    failedAuthAttempts.set(clientIp, { count: attempts, blockedUntil: 0 });
    console.warn(`⚠️ [Blindagem] Tentativa de login inválida do IP ${clientIp} (${attempts} de 5).`);
  }

  res.set('WWW-Authenticate', 'Basic realm="Painel Minerador PRO"');
  return res.status(401).send('🔒 Credenciais inválidas.');
}

app.use(panelAuthShield);


// Categorias mapeadas
const CATEGORIES = [
  { id: 'ofertas', name: '⚡ OFERTAS RELÂMPAGO (Até 80% OFF)', url: 'https://www.mercadolivre.com.br/ofertas', isDeals: true },
  { id: 'geral', name: '🏆 Geral (Mais Vendidos)', url: 'https://www.mercadolivre.com.br/ofertas?sort_by=best_seller', isDeals: true },
  { id: 'eletronicos', name: '🎧 Eletrônicos & Áudio', url: 'https://www.mercadolivre.com.br/ofertas?category=MLB1000', isDeals: true },
  { id: 'eletrodomesticos', name: '❄️ Eletrodomésticos & Climatização', url: 'https://www.mercadolivre.com.br/ofertas?category=MLB5726', isDeals: true },
  { id: 'informatica', name: '💻 Informática & Acessórios', url: 'https://www.mercadolivre.com.br/ofertas?category=MLB1648', isDeals: true },
  { id: 'celulares', name: '📱 Celulares e Telefones', url: 'https://www.mercadolivre.com.br/ofertas?category=MLB1051', isDeals: true },
  { id: 'casa', name: '🏠 Casa & Cozinha', url: 'https://www.mercadolivre.com.br/ofertas?category=MLB1574', isDeals: true },
  { id: 'beleza', name: '💄 Beleza & Cuidado', url: 'https://www.mercadolivre.com.br/ofertas?category=MLB1246', isDeals: true },
  { id: 'ferramentas', name: '🔧 Ferramentas', url: 'https://www.mercadolivre.com.br/ofertas?category=MLB263532', isDeals: true },
  { id: 'games', name: '🎮 Games & Consoles', url: 'https://www.mercadolivre.com.br/ofertas?category=MLB1144', isDeals: true },
  { id: 'esportes', name: '⚽ Esportes & Fitness', url: 'https://www.mercadolivre.com.br/ofertas?category=MLB1276', isDeals: true },
];

const cache = new Map();
const CACHE_TTL = 3 * 60 * 1000;

function parseCleanPrice(ariaLabel, fractionText, centsText) {
  if (ariaLabel) {
    const match = ariaLabel.match(/([\d\.]+)\s*reais(?:\s*com\s*(\d+)\s*centavos)?/i);
    if (match) {
      const intPart = match[1].replace(/\./g, '');
      const centPart = match[2] ? match[2].padEnd(2, '0').slice(0, 2) : '00';
      const parsed = parseFloat(`${intPart}.${centPart}`);
      if (!isNaN(parsed) && parsed > 0) return parsed;
    }
  }

  if (fractionText) {
    const intPart = fractionText.replace(/[^\d]/g, '');
    const centPart = centsText ? centsText.replace(/[^\d]/g, '').padEnd(2, '0').slice(0, 2) : '00';
    const parsed = parseFloat(`${intPart}.${centPart}`);
    if (!isNaN(parsed) && parsed > 0) return parsed;
  }

  return null;
}

function isLegitProduct(title, price) {
  if (!title || !price || price < 5 || price > 50000) return false;
  const lower = title.toLowerCase();
  const blackList = [
    // Gift cards e moedas virtuais
    'cartão presente', 'gift card', 'razer gold', 'google play', 'playstation store', 'xbox live', 'roblox', 'recarga de celular',
    // 3D Printing / Filamentos (muito técnico para grupo geral de promoções)
    'filamento', 'filamento pla', 'filamento petg', 'filamento abs', 'filamento 3d', 'impressora 3d', 'caneta 3d', 'resina 3d', 'bico impressora', 'hotend', 'extrusora',
    // Peças industriais / consumíveis pesados / miudezas
    'eletrodo de solda', 'eletrodo 6013', 'eletrodo 7018', 'disco de corte', 'disco de desbaste', 'disco flap', 'broca para concreto', 'broca sds', 'rebolo', 'macho tarracha', 'tarraxa',
    // Peças de reposição automotiva que ninguém compra por impulso
    'retentor', 'junta cabeçote', 'junta do cabecote', 'carburador', 'chicote eletrico', 'bico injetor', 'reparo bico', 'disco de tacografo', 'pastilha de freio', 'cilindro mestre'
  ];
  return !blackList.some(term => lower.includes(term));
}

// Filtro rápido de URL de imagem: descarta data URI, SVG ou logos vazios
function hasValidImageUrl(img) {
  if (!img || typeof img !== 'string') return false;
  const s = img.trim();
  if (s.startsWith('data:')) return false;
  if (s.includes('logo__large_plus')) return false;
  if (s.endsWith('.svg') || s.includes('.svg?')) return false;
  return s.startsWith('http://') || s.startsWith('https://');
}

// Extrai com segurança a melhor URL de imagem real do produto (ignorando placeholders lazy-loading)
function extractProductImage($el) {
  let found = null;
  $el.find('img').each((_, im) => {
    if (found) return;
    const $im = cheerio.load(im)('img');
    const dataSrc = $im.attr('data-src') || $im.attr('data-srcset')?.split(' ')[0];
    const src = $im.attr('src');
    const srcset = $im.attr('srcset')?.split(' ')[0];

    // Se tiver data-src real (usado no lazy loading do Mercado Livre)
    if (dataSrc && dataSrc.startsWith('http') && !dataSrc.includes('logo__large_plus') && !dataSrc.includes('.svg') && !dataSrc.startsWith('data:')) {
      found = dataSrc;
      return;
    }

    // Se tiver src real (não placeholder data:)
    if (src && src.startsWith('http') && !src.includes('logo__large_plus') && !src.includes('.svg') && !src.startsWith('data:')) {
      found = src;
      return;
    }

    if (srcset && srcset.startsWith('http') && !srcset.includes('logo__large_plus') && !srcset.includes('.svg') && !srcset.startsWith('data:')) {
      found = srcset;
      return;
    }
  });

  if (!found) {
    // Procura no container pai
    $el.closest('.andes-card, .poly-card, .promotion-item, .dynamic-carousel__item').find('img').each((_, im) => {
      if (found) return;
      const $im = cheerio.load(im)('img');
      const dataSrc = $im.attr('data-src') || $im.attr('data-srcset')?.split(' ')[0];
      const src = $im.attr('src');
      if (dataSrc && dataSrc.startsWith('http') && !dataSrc.includes('logo__large_plus') && !dataSrc.startsWith('data:')) {
        found = dataSrc;
      } else if (src && src.startsWith('http') && !src.includes('logo__large_plus') && !src.startsWith('data:')) {
        found = src;
      }
    });
  }

  return found;
}

// Extrai e valida cupom legítimo do Mercado Livre (evitando textos corrompidos ou falsos)
function extractCleanCoupon($el) {
  if (!$el) return null;
  const couponEl = $el.find('[class*="poly-component__coupon"], [class*="coupon"], [class*="cupom"]');
  let rawText = couponEl.length ? couponEl.first().text().trim() : '';

  if (!rawText) {
    const cardText = $el.text();
    const codeMatch = cardText.match(/cupom(?:\s*:\s*|\s+)([A-Z0-9_-]{3,15})/i);
    if (codeMatch && !/^(de|com|no|off|\d+%)$/i.test(codeMatch[1])) {
      return codeMatch[1].toUpperCase();
    }
    return null;
  }

  // 1. Código de cupom explícito em letras/números (ex: "Cupom MELI10", "Cupom: VALE15")
  const codeMatch = rawText.match(/cupom(?:\s*:\s*|\s+de\s+|\s+)([A-Z0-9_-]{3,15})/i);
  if (codeMatch && !/^(de|com|no|off|\d+%)$/i.test(codeMatch[1])) {
    return codeMatch[1].toUpperCase();
  }

  // 2. Porcentagem legítima de cupom (5% a 50% OFF)
  const pctMatch = rawText.match(/\b([1-5]?\d)%\s*OFF/i);
  if (pctMatch) {
    const pct = parseInt(pctMatch[1], 10);
    if (pct >= 5 && pct <= 50) return `${pct}% OFF`;
  }

  // 3. Valor em reais fixo (ex: R$ 10 OFF, R$ 20 OFF)
  const valMatch = rawText.match(/R\$\s*(\d{1,3}(?:,\d{2})?)\s*OFF/i);
  if (valMatch) {
    return `R$ ${valMatch[1]} OFF`;
  }

  return null;
}

// Normaliza e valida qualquer string de cupom
function parseCouponString(couponStr) {
  if (!couponStr || typeof couponStr !== 'string') return null;
  const clean = couponStr.trim();
  if (!clean) return null;

  // 1. Código puro de cupom (ex: "MELI10", "VALE15")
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
}

// Headers modernos idênticos a navegador Chromium atual para evitar bloqueio / redirect de tráfego suspeito do Mercado Livre
const ML_REQUEST_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
  'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7',
  'Sec-Ch-Ua': '"Chromium";v="124", "Google Chrome";v="124", "Not-A.Brand";v="99"',
  'Sec-Ch-Ua-Mobile': '?0',
  'Sec-Ch-Ua-Platform': '"Windows"',
  'Sec-Fetch-Dest': 'document',
  'Sec-Fetch-Mode': 'navigate',
  'Sec-Fetch-Site': 'none',
  'Sec-Fetch-User': '?1',
  'Upgrade-Insecure-Requests': '1'
};

// Gerenciamento de Sessão e Cookies Autenticados do Mercado Livre (.ml_auth)
const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const ML_AUTH_DIR = path.join(__dirname, '.ml_auth');


let mlCookieHeader = '';
let mlCookieLastRefreshed = 0;
let isRefreshingCookies = false;
const COOKIE_TTL = 30 * 60 * 1000; // 30 minutos

async function refreshMLCookies(force = false) {
  if (isRefreshingCookies) return mlCookieHeader;
  if (!force && mlCookieHeader && (Date.now() - mlCookieLastRefreshed < COOKIE_TTL)) {
    return mlCookieHeader;
  }
  isRefreshingCookies = true;
  console.log('🍪 [Sessão ML] Atualizando cookies de sessão via .ml_auth para garantir fluxo ininterrupto de ofertas...');
  try {
    cleanStaleLocks(ML_AUTH_DIR);
    const browser = await puppeteer.launch({
      headless: "new",
      executablePath: getBrowserExecutable(),
      userDataDir: fs.existsSync(ML_AUTH_DIR) ? ML_AUTH_DIR : undefined,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-blink-features=AutomationControlled'
      ]
    });
    const page = await browser.newPage();
    await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36');
    await page.goto('https://www.mercadolivre.com.br/ofertas', { waitUntil: 'domcontentloaded', timeout: 25000 });
    const cookies = await page.cookies();
    await browser.close();

    if (cookies && cookies.length > 0) {
      mlCookieHeader = cookies.map(c => `${c.name}=${c.value}`).join('; ');
      mlCookieLastRefreshed = Date.now();
      console.log(`✅ [Sessão ML] ${cookies.length} cookies atualizados com sucesso!`);
    }
  } catch (err) {
    console.warn(`⚠️ [Sessão ML] Aviso ao atualizar cookies: ${err.message}`);
  } finally {
    isRefreshingCookies = false;
  }
  return mlCookieHeader;
}

function getMLHeaders() {
  const headers = { ...ML_REQUEST_HEADERS };
  if (mlCookieHeader) {
    headers['Cookie'] = mlCookieHeader;
  }
  return headers;
}


// ==========================================================
// COLETOR RESILIENTE DE OFERTAS AO VIVO (MERCADO LIVRE)
// ==========================================================
const CATEGORY_KEYWORDS = {
  ofertas: ['mercadolivre', 'promocao'],
  geral: ['mercadolivre', 'mais vendidos'],
  eletronicos: ['eletronicos', 'fone', 'bluetooth', 'caixa de som'],
  eletrodomesticos: ['eletrodomesticos', 'airfryer', 'liquidificador', 'geladeira'],
  informatica: ['informatica', 'notebook', 'teclado', 'mouse', 'monitor'],
  celulares: ['celular', 'smartphone', 'iphone', 'xiaomi', 'samsung'],
  casa: ['casa', 'cozinha', 'panela', 'jogo de cama', 'organizacao'],
  beleza: ['beleza', 'perfume', 'barbeador', 'cabelo', 'skincare'],
  ferramentas: ['ferramenta', 'furadeira', 'parafusadeira', 'maleta'],
  games: ['gamer', 'console', 'ps5', 'xbox', 'nintendo', 'jogos'],
  esportes: ['esporte', 'bicicleta', 'tenis', 'suplemento', 'academia']
};

async function scrapeMercadoLivreFeedFallback(targetUrl = '', categoryId = '') {
  const safeEndpoints = [
    'https://www.mercadolivre.com.br/mais-vendidos',
    'https://www.mercadolivre.com.br/c/eletronicos-audio-e-video',
    'https://www.mercadolivre.com.br/c/eletrodomesticos',
    'https://www.mercadolivre.com.br/c/casa-moveis-e-decoracao',
    'https://www.mercadolivre.com.br/c/ferramentas',
    'https://www.mercadolivre.com.br/c/informatica',
    'https://www.mercadolivre.com.br/c/celulares-e-telefones',
    'https://www.mercadolivre.com.br/c/beleza-e-cuidado-pessoal',
    'https://www.mercadolivre.com.br/c/esportes-e-fitness',
    'https://www.mercadolivre.com.br/c/calcados-roupas-e-bolsas',
    'https://www.mercadolivre.com.br/c/acessorios-para-veiculos',
    'https://www.mercadolivre.com.br/c/animais',
    'https://www.mercadolivre.com.br/c/bebes'
  ];

  let selectedUrl = resolveSafeMLUrl(targetUrl);
  if (!selectedUrl || selectedUrl.includes('gatry') || selectedUrl.includes('ofertas')) {
    selectedUrl = safeEndpoints[Math.floor(Math.random() * safeEndpoints.length)];
  }

  // Tenta o endpoint seguro oficial do Mercado Livre
  try {
    const deals = await scrapeDealsPage(selectedUrl);
    if (deals && deals.length > 0) return deals;
  } catch (_) {}

  // Se o endpoint primário falhar, rotaciona entre as outras categorias oficiais seguras
  for (const endpoint of safeEndpoints) {
    if (endpoint === selectedUrl) continue;
    try {
      const moreDeals = await scrapeDealsPage(endpoint);
      if (moreDeals && moreDeals.length > 0) return moreDeals;
    } catch (_) {}
  }

  return [];
}

// Resolve URLs seguras e diretas do Mercado Livre (evita bloqueio e account-verification do endpoint /ofertas)
function resolveSafeMLUrl(targetUrl) {
  if (!targetUrl || typeof targetUrl !== 'string') return 'https://www.mercadolivre.com.br/mais-vendidos';
  if (targetUrl.includes('/c/') || targetUrl.includes('/mais-vendidos')) {
    return targetUrl;
  }
  
  const catMap = {
    'MLB1000': 'https://www.mercadolivre.com.br/c/eletronicos-audio-e-video',
    'MLB5726': 'https://www.mercadolivre.com.br/c/eletrodomesticos',
    'MLB1648': 'https://www.mercadolivre.com.br/c/informatica',
    'MLB1051': 'https://www.mercadolivre.com.br/c/celulares-e-telefones',
    'MLB1574': 'https://www.mercadolivre.com.br/c/casa-moveis-e-decoracao',
    'MLB1246': 'https://www.mercadolivre.com.br/c/beleza-e-cuidado-pessoal',
    'MLB263532': 'https://www.mercadolivre.com.br/c/ferramentas',
    'MLB1144': 'https://www.mercadolivre.com.br/c/games',
    'MLB1276': 'https://www.mercadolivre.com.br/c/esportes-e-fitness',
    'MLB1430': 'https://www.mercadolivre.com.br/c/calcados-roupas-e-bolsas',
    'MLB1743': 'https://www.mercadolivre.com.br/c/acessorios-para-veiculos',
    'MLB1071': 'https://www.mercadolivre.com.br/c/animais',
    'MLB1384': 'https://www.mercadolivre.com.br/c/bebes',
    'fogao': 'https://www.mercadolivre.com.br/c/eletrodomesticos',
    'cooktop': 'https://www.mercadolivre.com.br/c/eletrodomesticos',
    'geladeira': 'https://www.mercadolivre.com.br/c/eletrodomesticos',
    'smart tv': 'https://www.mercadolivre.com.br/c/eletronicos-audio-e-video',
    'tv': 'https://www.mercadolivre.com.br/c/eletronicos-audio-e-video',
    'iphone': 'https://www.mercadolivre.com.br/c/celulares-e-telefones',
    'lava': 'https://www.mercadolivre.com.br/c/eletrodomesticos',
    'ar-condicionado': 'https://www.mercadolivre.com.br/c/eletrodomesticos'
  };

  const lower = targetUrl.toLowerCase();
  for (const [code, safeUrl] of Object.entries(catMap)) {
    if (lower.includes(code.toLowerCase())) return safeUrl;
  }

  return 'https://www.mercadolivre.com.br/mais-vendidos';
}

// Scraper de Ofertas
async function scrapeDealsPage(rawTargetUrl) {
  const targetUrl = resolveSafeMLUrl(rawTargetUrl);
  const cached = cache.get(targetUrl);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL && cached.data?.length > 0) {
    return cached.data;
  }

  if (!mlCookieHeader) {
    await refreshMLCookies();
  }

  let res;
  try {
    res = await axios.get(targetUrl, {
      headers: getMLHeaders(),
      timeout: 15000,
    });
  } catch (err) {
    console.warn(`⚠️ [Scraper] Falha ao carregar ofertas de ${targetUrl}: ${err.message}`);
    return [];
  }

  let finalUrl = res.request?.res?.responseUrl || targetUrl;
  let isBlocked = finalUrl.includes('account-verification') || res.data?.includes('suspicious-traffic') || res.data?.includes('snoopy-script');

  if (isBlocked) {
    console.warn(`⚠️ [Scraper] Desafio anti-bot detectado em ${targetUrl}. Renovando cookies de sessão...`);
    await refreshMLCookies(true);
    try {
      res = await axios.get(targetUrl, {
        headers: getMLHeaders(),
        timeout: 15000,
      });
      finalUrl = res.request?.res?.responseUrl || targetUrl;
      isBlocked = finalUrl.includes('account-verification') || res.data?.includes('suspicious-traffic') || res.data?.includes('snoopy-script');
    } catch (e) {
      isBlocked = true;
    }
  }

  if (isBlocked) {
    console.warn(`⚠️ [Scraper] Verificação de segurança detectada ao acessar ${targetUrl}. Utilizando coletor de ofertas ao vivo resiliente...`);
    const fallbackProducts = await scrapeMercadoLivreFeedFallback(targetUrl);
    if (fallbackProducts.length > 0) {
      cache.set(targetUrl, { timestamp: Date.now(), data: fallbackProducts });
      return fallbackProducts;
    }
    return [];
  }

  const $ = cheerio.load(res.data);
  const products = [];

  $('.poly-card, .promotion-item, .ui-search-result, .andes-card, [class*="poly-card"]').each((i, el) => {
    const $el = $(el);
    const link = $el.find('a[href*="MLB"]').first().attr('href') || $el.find('a').attr('href');
    const title = $el.find('[class*="poly-component__title"], [class*="title"], h2, h3').first().text().trim();
    const img = extractProductImage($el);

    // Extração limpa e validada de cupom do produto
    const coupon = extractCleanCoupon($el);

    // Preço Atual: extrai estritamente do container de preço atual (.poly-price__current)
    let currentPriceEl = $el.find('.poly-price__current .andes-money-amount').first();
    if (!currentPriceEl.length) currentPriceEl = $el.find('[class*="price__current"] .andes-money-amount').first();
    if (!currentPriceEl.length) currentPriceEl = $el.find('.andes-money-amount:not(s *):not(.andes-money-amount--previous)').first();
    const currentAria = currentPriceEl.attr('aria-label');
    const currentFraction = currentPriceEl.find('[class*="fraction"]').text().trim();
    const currentCents = currentPriceEl.find('[class*="cents"]').text().trim();
    const price = parseCleanPrice(currentAria, currentFraction, currentCents);

    // Preço Antigo: extrai estritamente de tags <s> de preço anterior
    const oldPriceEl = $el.find('.poly-price__labels s.andes-money-amount, s.andes-money-amount, .andes-money-amount--previous').first();
    const oldAria = oldPriceEl.attr('aria-label');
    const oldFraction = oldPriceEl.find('[class*="fraction"]').text().trim();
    const oldCents = oldPriceEl.find('[class*="cents"]').text().trim();
    const parsedOld = parseCleanPrice(oldAria, oldFraction, oldCents);
    const oldPrice = (parsedOld && price && parsedOld > price) ? parsedOld : null;

    let discountText = $el.find('.poly-price__discount-polylabel, [class*="discount"], .polylabel-pill').first().text().trim();
    if (!discountText && oldPrice && price && oldPrice > price) {
      const discountPct = Math.round(((oldPrice - price) / oldPrice) * 100);
      discountText = `${discountPct}% OFF`;
    }

    const cardText = $el.text();
    const salesMatch = cardText.match(/\+(\d+\s*(?:mil)?)\s*vendidos/i);
    const salesCount = salesMatch ? `+${salesMatch[1]} vendidos` : null;
    const ratingMatch = cardText.match(/(\d\.\d)\s*\|\s*\+/);
    const rating = ratingMatch ? ratingMatch[1] : '4.8';

    const isFreeShipping = cardText.toLowerCase().includes('frete grátis') || cardText.toLowerCase().includes('chegará grátis') || (price && price >= 79);
    const isFull = cardText.includes('FULL') || (link && link.includes('full'));
    const unitDesc = $el.find('.poly-price__unit-description').text().trim();
    const isPix = unitDesc.toLowerCase().includes('pix');

    if (title && price && link && img && isLegitProduct(title, price)) {
      const cleanLink = link.startsWith('http') ? link : `https://www.mercadolivre.com.br${link}`;
      if (!products.some(p => p.link === cleanLink || p.title === title)) {
        products.push({
          id: `deal-${i}-${Math.random().toString(36).substring(2, 6)}`,
          rank: i + 1,
          title,
          price,
          priceFormatted: `R$ ${price.toFixed(2).replace('.', ',')}`,
          oldPrice: oldPrice,
          oldPriceFormatted: oldPrice ? `R$ ${oldPrice.toFixed(2).replace('.', ',')}` : null,
          discount: discountText || null,
          coupon: coupon,
          rating,
          salesCount,
          img: img,
          link: cleanLink,
          isFreeShipping,
          isFull,
          isPix,
        });
      }
    }
  });

  if (products.length > 0) {
    cache.set(targetUrl, { data: products, timestamp: Date.now() });
  }
  if (products.length === 0) {
    const fallbackProducts = await scrapeMercadoLivreFeedFallback(targetUrl);
    if (fallbackProducts.length > 0) {
      cache.set(targetUrl, { timestamp: Date.now(), data: fallbackProducts });
      return fallbackProducts;
    }
  }

  return products;
}

// Scraper de Mais Vendidos
async function scrapeBestSellers(targetUrl) {
  const cached = cache.get(targetUrl);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL && cached.data?.length > 0) {
    return cached.data;
  }

  if (!mlCookieHeader) {
    await refreshMLCookies();
  }

  let res;
  try {
    res = await axios.get(targetUrl, {
      headers: getMLHeaders(),
      timeout: 15000,
    });
  } catch (err) {
    console.warn(`⚠️ [Scraper] Falha ao carregar mais vendidos de ${targetUrl}: ${err.message}`);
    return [];
  }

  let finalUrl = res.request?.res?.responseUrl || targetUrl;
  let isBlocked = finalUrl.includes('account-verification') || res.data?.includes('suspicious-traffic') || res.data?.includes('snoopy-script');

  if (isBlocked) {
    console.warn(`⚠️ [Scraper] Desafio anti-bot detectado em mais vendidos ${targetUrl}. Renovando cookies...`);
    await refreshMLCookies(true);
    try {
      res = await axios.get(targetUrl, {
        headers: getMLHeaders(),
        timeout: 15000,
      });
      finalUrl = res.request?.res?.responseUrl || targetUrl;
      isBlocked = finalUrl.includes('account-verification') || res.data?.includes('suspicious-traffic') || res.data?.includes('snoopy-script');
    } catch (e) {
      isBlocked = true;
    }
  }

  if (isBlocked) {
    console.warn(`⚠️ [Scraper] Verificação de segurança detectada em mais vendidos ${targetUrl}. Utilizando coletor resiliente...`);
    const fallbackProducts = await scrapeMercadoLivreFeedFallback(targetUrl);
    if (fallbackProducts.length > 0) {
      cache.set(targetUrl, { timestamp: Date.now(), data: fallbackProducts });
      return fallbackProducts;
    }
    return [];
  }

  const $ = cheerio.load(res.data);
  const products = [];

  // 1. Tenta extrair primeiro via poly-card (padrão moderno do Mercado Livre em /mais-vendidos)
  $('.poly-card, [class*="poly-card"]').each((i, el) => {
    const $el = $(el);
    const link = $el.find('a[href*="MLB"]').first().attr('href') || $el.find('a').attr('href');
    const title = $el.find('[class*="poly-component__title"], [class*="title"], h2, h3').first().text().trim();
    const img = extractProductImage($el);
    const coupon = extractCleanCoupon($el);

    let currentPriceEl = $el.find('.poly-price__current .andes-money-amount').first();
    if (!currentPriceEl.length) currentPriceEl = $el.find('[class*="price__current"] .andes-money-amount').first();
    if (!currentPriceEl.length) currentPriceEl = $el.find('.andes-money-amount:not(s *):not(.andes-money-amount--previous)').first();
    const currentAria = currentPriceEl.attr('aria-label');
    const currentFraction = currentPriceEl.find('[class*="fraction"]').text().trim();
    const currentCents = currentPriceEl.find('[class*="cents"]').text().trim();
    const price = parseCleanPrice(currentAria, currentFraction, currentCents);

    const oldPriceEl = $el.find('.poly-price__labels s.andes-money-amount, s.andes-money-amount, .andes-money-amount--previous').first();
    const oldAria = oldPriceEl.attr('aria-label');
    const oldFraction = oldPriceEl.find('[class*="fraction"]').text().trim();
    const oldCents = oldPriceEl.find('[class*="cents"]').text().trim();
    const parsedOld = parseCleanPrice(oldAria, oldFraction, oldCents);
    const oldPrice = (parsedOld && price && parsedOld > price) ? parsedOld : null;

    let discountText = $el.find('.poly-price__discount-polylabel, [class*="discount"], .polylabel-pill').first().text().trim();
    if (!discountText && oldPrice && price && oldPrice > price) {
      const discountPct = Math.round(((oldPrice - price) / oldPrice) * 100);
      discountText = `${discountPct}% OFF`;
    }

    const cardText = $el.text();
    const salesMatch = cardText.match(/\+(\d+\s*(?:mil)?)\s*vendidos/i);
    const salesCount = salesMatch ? `+${salesMatch[1]} vendidos` : null;
    const ratingMatch = cardText.match(/(\d\.\d)\s*\|\s*\+/);
    const rating = ratingMatch ? ratingMatch[1] : '4.8';

    const isFreeShipping = cardText.toLowerCase().includes('frete grátis') || cardText.toLowerCase().includes('chegará grátis') || (price && price >= 79);
    const isFull = cardText.includes('FULL') || (link && link.includes('full'));
    const unitDesc = $el.find('.poly-price__unit-description').text().trim();
    const isPix = unitDesc.toLowerCase().includes('pix');

    if (title && price && link && img && isLegitProduct(title, price)) {
      const cleanLink = link.startsWith('http') ? link : `https://www.mercadolivre.com.br${link}`;
      if (!products.some(p => p.link === cleanLink || p.title === title)) {
        products.push({
          id: `best-${i}-${Math.random().toString(36).substring(2, 6)}`,
          rank: i + 1,
          title,
          price,
          priceFormatted: `R$ ${price.toFixed(2).replace('.', ',')}`,
          oldPrice: oldPrice,
          oldPriceFormatted: oldPrice ? `R$ ${oldPrice.toFixed(2).replace('.', ',')}` : null,
          discount: discountText || null,
          coupon: coupon,
          rating,
          salesCount,
          img: img,
          link: cleanLink,
          isFreeShipping,
          isFull,
          isPix,
        });
      }
    }
  });

  // 2. Se não encontrou poly-cards, tenta via carrossel dinâmico
  if (products.length === 0) {
    $('a[href*="/p/MLB"], a[href*="MLB-"]').each((i, el) => {
      const $el = $(el);
      const href = $el.attr('href');
      const title = $el.find('.dynamic-carousel__title').text().trim() || $el.find('img').attr('alt') || '';
      const img = extractProductImage($el);
      const rankText = $el.find('.dynamic-carousel__pill-container--text').text().trim();
      
      const priceBlock = $el.find('.dynamic-carousel__price').text().trim();
      const priceMatch = priceBlock.match(/R\$\s*([\d\.]+)(?:,(\d{2}))?/);
      let price = null;
      if (priceMatch) {
        const intP = priceMatch[1].replace(/\./g, '');
        const centP = priceMatch[2] || '00';
        price = parseFloat(`${intP}.${centP}`);
      }

      let coupon = null;
      const couponEl = $el.find('[class*="coupon"], [class*="cupom"]');
      if (couponEl.length) coupon = couponEl.first().text().trim();

      if (title && price && href && img && isLegitProduct(title, price)) {
        const rankMatch = rankText.match(/(\d+)º/);
        const rank = rankMatch ? parseInt(rankMatch[1]) : products.length + 1;

        if (!products.some(p => p.link === href)) {
          products.push({
            id: `mlb-${rank}-${Math.random().toString(36).substring(2, 6)}`,
            rank,
            title,
            price,
            priceFormatted: `R$ ${price.toFixed(2).replace('.', ',')}`,
            oldPrice: null,
            oldPriceFormatted: null,
            discount: null,
            coupon: coupon,
            rating: '4.8',
            salesCount: '+1mil vendidos',
            img: img,
            link: href.startsWith('http') ? href : `https://www.mercadolivre.com.br${href}`,
            isFreeShipping: price > 79,
            isFull: true,
          });
        }
      }
    });
  }

  if (products.length > 0) {
    cache.set(targetUrl, { data: products, timestamp: Date.now() });
  }
  return products;
}

// ==========================================================
// MOTOR DE AUTOMAÇÃO WHATSAPP WEB
// ==========================================================
let waClient = null;
let waStatus = 'disconnected'; // 'disconnected' | 'qr_ready' | 'authenticating' | 'ready'
let qrCodeDataUrl = null;
let isAutoPosting = false;
let nextPostTimeout = null;
let nextPostTimestamp = null;
let consecutiveMediaFailures = 0;
let lastWaError = null;
const HISTORY_FILE = path.join(__dirname, 'posted-history.json');
const CONFIG_FILE = path.join(__dirname, 'autopost-config.json');

// ==========================================================
// SISTEMA ANTI-REPETIÇÃO BLINDADO (FINGERPRINTING & MEMÓRIA)
// ==========================================================
const postedIdsSet = new Set();
const postedSlugsSet = new Set();
const postedTitlesSet = new Set();
let postedRecords = [];

// Extrai assinaturas completas de um produto (IDs reais, Slugs, Título Normalizado e Tokens)
function extractProductSignatures(product) {
  if (!product) return { ids: [], slug: '', normalizedTitle: '', tokens: [] };
  const ids = new Set();
  const rawUrl = product.link || '';
  let slug = '';

  if (product.id && typeof product.id === 'string' && !product.id.startsWith('deal-') && !product.id.startsWith('mlb-')) {
    ids.add(product.id.replace(/-/g, '').toUpperCase());
  }

  try {
    const u = new URL(rawUrl.startsWith('http') ? rawUrl : `https://www.mercadolivre.com.br${rawUrl}`);
    const pathname = u.pathname;

    // 1. Catálogo oficial: /p/MLB12345678
    const pMatch = pathname.match(/\/p\/(MLB\d+)/i);
    if (pMatch) ids.add(pMatch[1].toUpperCase());

    // 2. Produto universal: /up/MLBU12345678
    const upMatch = pathname.match(/\/up\/(MLBU?\d+)/i);
    if (upMatch) ids.add(upMatch[1].toUpperCase());

    // 3. Código MLB direto no caminho: /MLB-1234567890 ou /MLB1234567890
    const mlbPathMatch = pathname.match(/\/(MLB-?\d+)/i);
    if (mlbPathMatch) {
      ids.add(mlbPathMatch[1].replace(/-/g, '').toUpperCase());
    }

    // 4. Código do item nos parâmetros: wid=MLB... ou item_id=MLB...
    const wid = u.searchParams.get('wid') || u.searchParams.get('item_id');
    if (wid && /MLB-?\d+/i.test(wid)) {
      ids.add(wid.replace(/-/g, '').toUpperCase());
    }

    // 5. Slug único da URL do produto
    const slugMatch = pathname.match(/\/MLB-?\d+-([a-z0-9-]+?)(?:-_JM|\/|$)/i);
    if (slugMatch && slugMatch[1].length > 4) {
      slug = slugMatch[1].toLowerCase();
    } else {
      const parts = pathname.split('/').filter(Boolean);
      for (const part of parts) {
        if (part === 'p' || part === 'up' || /^MLB-?\d+/i.test(part)) continue;
        const cleanedPart = part.replace(/^MLB-?\d+-?/i, '').replace(/-\_JM$/i, '');
        if (cleanedPart.length > 5) {
          slug = cleanedPart.toLowerCase();
          break;
        }
      }
    }
  } catch (e) {
    const urlWithoutDeal = rawUrl.replace(/deal(?:%3A|:)[^\s&#?]+/gi, '');
    const m = urlWithoutDeal.match(/(MLB-?\d+)/i);
    if (m) ids.add(m[1].replace(/-/g, '').toUpperCase());
  }

  // Título normalizado para comparação exata (sem acentos, pontuações ou espaços extras)
  const rawTitle = (product.title || '').trim();
  const normalizedTitle = rawTitle
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Tokens essenciais para comparação difusa (ignora stopwords e termos genéricos de spam)
  const stopWords = new Set([
    'de', 'da', 'do', 'das', 'dos', 'para', 'pra', 'com', 'sem', 'em', 'no', 'na', 'nos', 'nas',
    'um', 'uma', 'uns', 'umas', 'o', 'a', 'os', 'as', 'e', 'ou', 'se', 'por', 'original', 'novo',
    'kit', 'promocao', 'oferta', 'frete', 'gratis', 'envio', 'imediato', 'unidades', 'un', 'pecas',
    'top', 'super', 'qualidade', 'pronta', 'entrega', 'nota', 'fiscal', 'brinde', 'barato', 'brasil',
    'masculino', 'masculina', 'feminino', 'feminina', 'adulto', 'infantil', 'unissex',
    'cor', 'preto', 'preta', 'branco', 'branca', 'azul', 'rosa', 'cinza', 'verde', 'vermelho', 'vermelha', 'amarelo', 'amarela',
    'tamanho', 'casual', 'conforto', 'ultra', 'slim', 'premium', 'basica', 'basico', 'lisa', 'liso',
    'bivolt', '110v', '220v', '127v', 'frio', 'quente', 'led', 'wifi', 'bluetooth', 'fio',
    'camera', 'seguranca', 'prova', 'agua', 'digital', 'analogico', 'recarregavel'
  ]);
  const tokens = normalizedTitle
    .split(' ')
    .filter(w => w.length > 2 && !stopWords.has(w) && !/^\d+$/.test(w));

  return {
    ids: Array.from(ids),
    slug: slug || '',
    normalizedTitle,
    tokens
  };
}

function loadHistory() {
  try {
    if (fs.existsSync(HISTORY_FILE)) {
      const raw = fs.readFileSync(HISTORY_FILE, 'utf8');
      const data = JSON.parse(raw);

      if (Array.isArray(data)) {
        if (data.length > 0 && typeof data[0] === 'object') {
          // Formato estruturado rico
          postedRecords = [];
          for (const rec of data) {
            if (!rec || typeof rec !== 'object') continue;
            const t = (rec.title || '').toLowerCase();
            const idStr = String(rec.id || '').toLowerCase();
            if (t.includes('concurrently') || t.includes('copystyle') || t.includes('start":') || idStr.includes('concurrently') || idStr.includes('copystyle')) {
              continue;
            }

            // Garante tokens calculados e limpos
            if (!rec.tokens || !rec.tokens.length) {
              const sig = extractProductSignatures({ title: rec.title || rec.normalizedTitle || '' });
              rec.tokens = sig.tokens;
            }

            postedRecords.push(rec);

            if (Array.isArray(rec.ids)) {
              rec.ids.forEach(id => postedIdsSet.add(id));
            } else if (rec.id) {
              postedIdsSet.add(String(rec.id).replace(/-/g, '').toUpperCase());
            }
            if (rec.slug) postedSlugsSet.add(rec.slug);
            if (rec.normalizedTitle) postedTitlesSet.add(rec.normalizedTitle);
            if (rec.title) {
              const norm = rec.title.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
              postedTitlesSet.add(norm);
            }
          }
        } else {
          // Formato legado (array de strings: IDs e títulos)
          for (const item of data) {
            if (typeof item === 'string') {
              if (item.startsWith('MLB')) {
                postedIdsSet.add(item.replace(/-/g, '').toUpperCase());
              } else {
                const norm = item.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
                postedTitlesSet.add(norm);
              }
            }
          }
        }
        console.log(`🛡️ [Anti-Repetição] Histórico carregado: ${postedIdsSet.size} IDs, ${postedSlugsSet.size} Slugs e ${postedTitlesSet.size} Títulos bloqueados.`);
      }
    }
  } catch (e) {
    console.warn('Aviso ao carregar histórico anti-repetição:', e.message);
  }
}

function saveHistory() {
  try {
    // Capacidade para 15.000 ofertas registradas sem perda
    if (postedRecords.length > 0) {
      const listToSave = postedRecords.slice(-15000);
      fs.writeFileSync(HISTORY_FILE, JSON.stringify(listToSave, null, 2), 'utf8');
    } else {
      const list = Array.from(new Set([...postedIdsSet, ...postedTitlesSet])).slice(-15000);
      fs.writeFileSync(HISTORY_FILE, JSON.stringify(list, null, 2), 'utf8');
    }
  } catch (e) {
    console.warn('Aviso ao salvar histórico anti-repetição:', e.message);
  }
}

// Inicializa a base anti-repetição na memória
loadHistory();

function extractNumericPrice(val) {
  if (typeof val === 'number') return val;
  if (!val) return 0;
  const clean = String(val).replace(/[^\d,.-]/g, '').replace(',', '.');
  const num = parseFloat(clean);
  return isNaN(num) ? 0 : num;
}

function isSignificantPriceDrop(currentProduct, pastRecord) {
  if (!currentProduct || !pastRecord) return false;
  const currentPrice = extractNumericPrice(currentProduct.price);
  const pastPrice = extractNumericPrice(pastRecord.priceNum || pastRecord.price);
  if (!currentPrice || !pastPrice || currentPrice <= 0 || pastPrice <= 0) return false;
  // Considera queda de preço real se o produto estiver pelo menos 5% mais barato que da última vez
  return currentPrice <= pastPrice * 0.95;
}

function isProductAlreadyPosted(product, windowHours = 72) {
  if (!product) return true;
  const sig = extractProductSignatures(product);
  const now = Date.now();
  const maxAgeMs = windowHours * 60 * 60 * 1000;

  // 1. Verificação por ID do Mercado Livre (respeitando janela temporal de retenção de 72h)
  for (const id of sig.ids) {
    const rec = postedRecords.find(r => r.ids && r.ids.includes(id));
    if (rec && (!rec.postedAt || (now - rec.postedAt < maxAgeMs))) {
      if (isSignificantPriceDrop(product, rec)) {
        console.log(`📉 [Anti-Repetição] Queda de preço em "${product.title}" (${rec.price} ➔ ${product.priceFormatted || product.price}). Permitindo reenvio como nova oportunidade!`);
        continue;
      }
      return true;
    }
  }

  // 2. Verificação por Slug de URL do anúncio
  if (sig.slug && sig.slug.length > 5) {
    const rec = postedRecords.find(r => r.slug === sig.slug);
    if (rec && (!rec.postedAt || (now - rec.postedAt < maxAgeMs))) {
      if (isSignificantPriceDrop(product, rec)) {
        console.log(`📉 [Anti-Repetição] Queda de preço por slug em "${product.title}". Permitindo reenvio!`);
      } else {
        return true;
      }
    }
  }

  // 3. Verificação por Título normalizado exato
  if (sig.normalizedTitle) {
    const rec = postedRecords.find(r => r.normalizedTitle === sig.normalizedTitle);
    if (rec && (!rec.postedAt || (now - rec.postedAt < maxAgeMs))) {
      if (isSignificantPriceDrop(product, rec)) {
        console.log(`📉 [Anti-Repetição] Queda de preço por título em "${product.title}". Permitindo reenvio!`);
      } else {
        return true;
      }
    }
  }

  // 4. Verificação de Duplicata Real do Mesmo Produto
  if (sig.tokens && sig.tokens.length >= 3) {
    const s1 = new Set(sig.tokens);

    for (let i = postedRecords.length - 1; i >= 0; i--) {
      const rec = postedRecords[i];
      if (rec.postedAt && (now - rec.postedAt >= maxAgeMs)) continue;
      if (!rec.tokens || rec.tokens.length < 3) continue;

      const s2 = new Set(rec.tokens);
      let common = 0;
      for (const token of s1) {
        if (s2.has(token)) common++;
      }
      if (common === 0) continue;

      const unionLen = new Set([...s1, ...s2]).size;
      const jaccard = common / unionLen;
      const minLen = Math.min(s1.size, s2.size);
      const overlap = common / minLen;

      if (jaccard >= 0.70 || (overlap >= 0.85 && common >= 4)) {
        if (isSignificantPriceDrop(product, rec)) {
          console.log(`📉 [Anti-Repetição] Queda de preço por similaridade em "${product.title}". Permitindo reenvio!`);
          break;
        }
        return true;
      }
    }
  }

  return false;
}

function recordProductPosted(product) {
  if (!product) return;
  const sig = extractProductSignatures(product);

  for (const id of sig.ids) postedIdsSet.add(id);
  if (sig.slug && sig.slug.length > 5) postedSlugsSet.add(sig.slug);
  if (sig.normalizedTitle) postedTitlesSet.add(sig.normalizedTitle);

  const numPrice = extractNumericPrice(product.priceFormatted || product.price);

  const record = {
    id: sig.ids[0] || `MLB-${Date.now()}`,
    ids: sig.ids,
    slug: sig.slug,
    title: product.title || '',
    normalizedTitle: sig.normalizedTitle,
    tokens: sig.tokens,
    price: product.priceFormatted || product.price,
    priceNum: numPrice,
    postedAt: Date.now(),
    postedDate: new Date().toLocaleString('pt-BR')
  };

  postedRecords.push(record);
  saveHistory();
  const totalMemorized = postedRecords.length || Math.floor((postedIdsSet.size + postedTitlesSet.size) / 2);
  console.log(`🛡️ [Anti-Repetição 72h] Gravado na memória: "${product.title}" (${sig.ids.join(', ') || 'Sem ID'}) - Total protegido: ${totalMemorized}`);
}

// ==========================================================
// SISTEMA ANTI-MONOTONIA E DIVERSIFICAÇÃO DE OFERTAS
// Impede disparos repetitivos do mesmo tipo de produto no grupo
// (ex: várias parafusadeiras, várias creatinas ou fones seguidos)
// ==========================================================
const PRODUCT_FAMILIES = {
  ferramentas_geral: [
    'parafusadeira', 'furadeira', 'martelete', 'chave de impacto', 'esmerilhadeira',
    'tico tico', 'serra circular', 'serra marmore', 'moto esmeril', 'compressor de ar',
    'plaina eletrica', 'soprador termico', 'multimetro', 'alicate amperimetro',
    'jogo de ferramentas', 'maleta de ferramentas', 'jogo de chaves', 'jogo de soquete'
  ],
  suplementos: ['creatina', 'whey', 'hipercalorico', 'pre treino', 'bcaa', 'albumina'],
  audio_pessoal: ['fone de ouvido', 'headset', 'headphone', 'earphone', 'airpod', 'earbud', 'fone bluetooth'],
  audio_caixas: ['caixa de som', 'soundbar', 'alexa', 'echo dot', 'alto falante'],
  calcados: ['tenis', 'sapato', 'sandalia', 'chinelo', 'chuteira', 'bota'],
  cozinha_eletro: ['air fryer', 'fritadeira', 'liquidificador', 'batedeira', 'sanduicheira', 'grill', 'cafeteira', 'microondas'],
  climatizacao: ['ar condicionado', 'ventilador', 'climatizador', 'umidificador'],
  limpeza_automotiva: ['snow foam', 'lavadora alta pressao', 'aspirador', 'polidor'],
  utilidades_cama_banho: ['jogo de toalhas', 'toalha de banho', 'jogo de lencol', 'edredom', 'travesseiro'],
  panelas_cozinha: ['jogo de panelas', 'panela de pressao', 'frigideira', 'cacarola'],
  vestuario: ['camiseta', 'camisa', 'bermuda', 'short', 'cueca', 'calca jeans'],
  mochilas_malas: ['mochila', 'mala de viagem', 'bolsa termica'],
  relogios_smart: ['smartwatch', 'relogio inteligente', 'relogio digital'],
  pilhas_energia: ['pilha', 'pilhas alcalinas', 'carregador de pilha', 'inversor veicular'],
  seguranca: ['camera de seguranca', 'camera ip', 'camera wifi']
};

function normalizeTextForFamily(text) {
  if (!text) return '';
  return String(text).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9\s]/g, ' ');
}

function detectProductFamily(title) {
  if (!title) return null;
  const norm = normalizeTextForFamily(title);
  for (const [family, keywords] of Object.entries(PRODUCT_FAMILIES)) {
    for (const kw of keywords) {
      const kwNorm = normalizeTextForFamily(kw);
      if (norm.includes(kwNorm)) {
        return { family, matchedKeyword: kw };
      }
    }
  }
  return null;
}

function extractCoreNouns(title) {
  if (!title) return [];
  const norm = normalizeTextForFamily(title);
  const stopWords = new Set(['kit', 'com', 'para', 'sem', 'fio', 'bateria', 'baterias', 'profissional', 'original', 'unissex', 'masculino', 'feminino', 'preto', 'azul', 'amarelo', 'cinza', 'branco', '127v', '220v', 'bivolt', 'pro', 'plus', 'max', 'novo', 'nova']);
  return norm.split(/\s+/).filter(w => w.length >= 4 && !stopWords.has(w));
}

function isProductMonotonous(product, recentCount = 8, windowHours = 10) {
  if (!product || !product.title) return { monotonous: false };
  if (!postedRecords || postedRecords.length === 0) return { monotonous: false };

  const currentFamily = detectProductFamily(product.title);
  const currentNouns = extractCoreNouns(product.title);
  const now = Date.now();
  const maxAgeMs = windowHours * 60 * 60 * 1000;

  // 1. Janela de sequência curta: analisa os últimos recentCount envios
  const recentPosts = postedRecords.slice(-recentCount);
  for (const past of recentPosts) {
    if (!past || !past.title) continue;

    // A) Se for da mesma família de produtos
    if (currentFamily) {
      const pastFamily = detectProductFamily(past.title);
      if (pastFamily && pastFamily.family === currentFamily.family) {
        return {
          monotonous: true,
          reason: `família "${currentFamily.family}" já enviada recentemente em "${past.title}"`
        };
      }
    }

    // B) Se tiver substantivo de alto impacto idêntico
    const pastNouns = extractCoreNouns(past.title);
    for (const noun of currentNouns) {
      if (pastNouns.includes(noun)) {
        const highImpactWords = [
          'parafusadeira', 'furadeira', 'esmerilhadeira', 'martelete',
          'creatina', 'whey', 'fone', 'tenis', 'batedeira',
          'liquidificador', 'toalha', 'mochila', 'smartwatch',
          'ventilador', 'inversor', 'sanduicheira'
        ];
        if (highImpactWords.includes(noun)) {
          return {
            monotonous: true,
            reason: `termo "${noun}" já enviado recentemente no disparo "${past.title}"`
          };
        }
      }
    }
  }

  // 2. Trava de tempo extra para produtos de altíssima saturação (Ferramentas em geral, Suplementos)
  if (currentFamily && ['ferramentas_geral', 'suplementos'].includes(currentFamily.family)) {
    for (let i = postedRecords.length - 1; i >= 0; i--) {
      const past = postedRecords[i];
      if (past.postedAt && (now - past.postedAt > maxAgeMs)) break;
      const pastFamily = detectProductFamily(past.title);
      if (pastFamily && pastFamily.family === currentFamily.family) {
        const hoursAgo = past.postedAt ? Math.round((now - past.postedAt) / (3600 * 1000) * 10) / 10 : 0;
        return {
          monotonous: true,
          reason: `limite temporal ativo para ${currentFamily.family} (último envio há ${hoursAgo}h, mínimo ${windowHours}h)`
        };
      }
    }
  }

  return { monotonous: false };
}

function loadAutoPostConfig() {
  const defaults = {
    targetGroupId: '120363410039530708@g.us',
    targetGroupName: 'GARIMPO DE OFERTAS ML',
    affiliateTag: 'givi713407',
    affiliateTool: '23610538',
    socialVitrineUrl: 'https://meli.la/1gy3jND',
    delays: [3, 5, 7, 9, 12, 15, 25],
    copyStyle: 'urgencia',
    minDiscount: 20,
    isActive: true, // Flag para persistência e retomada autônoma 24/7
    operatingHours: {
      enabled: true,
      start: '07:30',
      end: '21:30'
    },
    antiBot: {
      enabled: true,
      typingSimulation: true,
      jitterSeconds: true,
      spintax: true,
    }
  };
  try {
    if (fs.existsSync(CONFIG_FILE)) {
      const saved = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
      return {
        ...defaults,
        ...saved,
        isActive: saved.isActive !== undefined ? saved.isActive : true,
        operatingHours: { ...defaults.operatingHours, ...(saved.operatingHours || {}) },
        antiBot: { ...defaults.antiBot, ...(saved.antiBot || {}) }
      };
    }
  } catch (e) {}
  return defaults;
}

function saveAutoPostConfig(cfg) {
  try {
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2), 'utf8');
  } catch (e) {}
}

// Verifica se o horário atual está na janela de funcionamento (Fuso oficial de Brasília America/Sao_Paulo)
function checkOperatingHours() {
  const cfg = autoPostConfig.operatingHours || { enabled: true, start: '07:30', end: '23:00' };
  if (!cfg.enabled) {
    return { isAllowed: true, formattedWake: null };
  }

  // Horário oficial no fuso horário de Brasília
  const now = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
  const currentMinutes = now.getHours() * 60 + now.getMinutes();

  const [startH, startM] = (cfg.start || '07:30').split(':').map(Number);
  const [endH, endM] = (cfg.end || '23:00').split(':').map(Number);

  const startMinutes = (isNaN(startH) ? 7 : startH) * 60 + (isNaN(startM) ? 30 : startM);
  const endMinutes = (isNaN(endH) ? 23 : endH) * 60 + (isNaN(endM) ? 0 : endM);

  // Está dentro do horário permitido?
  if (currentMinutes >= startMinutes && currentMinutes < endMinutes) {
    return { isAllowed: true, formattedWake: null };
  }

  // Período noturno/madrugada (repouso)
  const wakeDate = new Date(now);
  if (currentMinutes >= endMinutes) {
    wakeDate.setDate(wakeDate.getDate() + 1);
  }

  // Jitter humano aleatório no despertar matinal (entre 15 e 75 segundos após o minuto)
  const randomSec = Math.floor(Math.random() * 60) + 15;
  wakeDate.setHours(startH, startM, randomSec, 0);

  const waitMs = Math.max(wakeDate.getTime() - now.getTime(), 60000);
  const waitMinutes = Math.round(waitMs / (60 * 1000));
  const formattedWake = `${String(startH).padStart(2, '0')}:${String(startM).padStart(2, '0')}`;

  return {
    isAllowed: false,
    wakeDate,
    waitMs,
    waitMinutes,
    formattedWake
  };
}

let autoPostConfig = loadAutoPostConfig();
let postLogs = [];
let consecutiveSendFailures = 0;

let cachedGroups = [];

// Finaliza graciosamente processos residuais sem corromper arquivos LevelDB
function killZombieChromeAuth() {
  // Mantida como no-op segura para evitar travamentos de PowerShell e corrupção de sessões
}

// Limpa apenas travas de processo órfãs no perfil sem corromper bancos internos do Chromium
function cleanStaleLocks(dir) {
  if (!dir) return;
  try {
    const rootLocks = ['SingletonLock', 'SingletonCookie', 'SingletonSocket', 'DevToolsActivePort', 'lockfile'];
    for (const lockName of rootLocks) {
      for (const sub of ['', 'session']) {
        const p = path.join(dir, sub, lockName);
        try { fs.unlinkSync(p); } catch (e) {}
      }
    }
  } catch (e) {}
}

function getBrowserExecutable() {
  const linuxPaths = [
    '/usr/bin/chromium-browser',
    '/usr/bin/chromium',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/google-chrome'
  ];
  for (const p of linuxPaths) {
    if (fs.existsSync(p)) return p;
  }
  const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
  const edgePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
  if (fs.existsSync(chromePath)) return chromePath;
  if (fs.existsSync(edgePath)) return edgePath;
  return undefined;
}

let authHangTimeout = null;
let currentBrowserPid = null;
let isInitializingWhatsApp = false;
let cachedLatestWaVersion = '2.3000.1052379569-alpha';

// Consulta dinamicamente a versão ativa mais recente do WhatsApp Web suportada pela Meta
async function fetchLatestCompatibleWaVersion() {
  try {
    const res = await axios.get('https://raw.githubusercontent.com/wppconnect-team/wa-version/main/versions.json', { timeout: 6000 });
    if (res.data && res.data.versions && Array.isArray(res.data.versions)) {
      const nonBeta = res.data.versions.filter(v => !v.beta);
      const latest = nonBeta.pop() || res.data.currentVersion;
      if (latest) {
        cachedLatestWaVersion = typeof latest === 'string' ? latest : (latest.version || cachedLatestWaVersion);
        console.log(`🌐 [WhatsApp Web] Versão mais recente e compatível ativa: ${cachedLatestWaVersion}`);
        return cachedLatestWaVersion;
      }
    }
  } catch (e) {
    console.warn(`⚠️ [WhatsApp Web] wa-version remoto indisponível (${e.message}). Usando versão de contingência: ${cachedLatestWaVersion}`);
  }
  return cachedLatestWaVersion;
}

let pairingCode = null;

function sanitizePhoneNumber(phoneNumber) {
  if (!phoneNumber) return '';
  let clean = String(phoneNumber).replace(/\D/g, '');
  if (clean.startsWith('00')) clean = clean.replace(/^00+/, '');
  if (clean.startsWith('550')) clean = '55' + clean.slice(3);
  else if (clean.startsWith('0')) clean = clean.replace(/^0+/, '');
  if (clean.length === 10 || clean.length === 11) clean = '55' + clean;
  return clean;
}

// Blindagem segura e não-mutante contra erros internos de getters/memoize do WhatsApp Web
// (ex: "Data passed to getter must include an id property (it's how we memoize) but got undefined")
async function injectSafeGetterShield(page) {
  if (!page || page.isClosed()) return false;
  try {
    return await page.evaluate(() => {
      try {
        if (typeof window.WWebJS?.protectGetters === 'function') {
          window.WWebJS.protectGetters();
        }
      } catch (e) {}

      const getterModules = [
        'WAWebMsgGetters',
        'WAWebFrontendMsgGetters',
        'WAWebChatGetters',
        'WAWebFrontendChatGetters',
        'WAWebContactGetters',
        'WAWebFrontendContactGetters',
        'WAWebGroupMetadataGetters',
        'WAWebFrontendGroupMetadataGetters',
        'WAWebGroupParticipantGetters',
        'WAWebUnjoinedSubgroupMetadataGetters',
        'WAWebBusinessProfileGetters',
        'WAWebFrontendBusinessProfileGetters',
        'WAWebNewsletterMetadataGetters',
        'WAWebFrontendNewsletterMetadataGetters',
        'WAWebNewsletterPollVotesGetters',
        'WAWebFrontendNewsletterPollVotesGetters',
        'WAWebConnGetters',
        'WAWebStreamGetters',
        'WAWebMuteGetters',
        'WAWebCatalogGetters',
        'WAWebProductGetters',
        'WAWebProductImageGetters',
        'WAWebBroadcastMetadataGetters',
        'WAWebLabelGetters',
        'WAWebProfilePicThumbGetters',
        'WAWebSettingsGetters',
        'WAWebReactionsSendersGetters',
        'WAWebStatusGetters',
        'WAWebFrontendStatusGetters',
        'WAWebStickerGetters',
        'WAWebTextStatusGetters',
        'WAWebFrontendTextStatusGetters',
        'WAWebAiThreadGetters',
        'WAWebPresenceGetters',
        'WAWebFrontendPresenceGetters',
        'WAWebCommentGetters',
        'WAWebPinInChatGetters',
        'WAWebFrontendPinInChatGetters',
        'WAWebPollVoteGetters',
        'WAWebFrontendPollVoteGetters',
        'WAWebChatPreferenceGetters',
        'WAWebChatstateGetters'
      ];

      let count = 0;
      for (const modName of getterModules) {
        try {
          if (typeof window.require !== 'function') continue;
          const mod = window.require(modName);
          if (!mod) continue;
          for (const k of Object.keys(mod)) {
            if (typeof mod[k] === 'function' && !mod[k].__safeShielded) {
              const orig = mod[k];
              const safeFn = function(item) {
                if (item == null) return undefined;
                try {
                  return orig.apply(this, arguments);
                } catch (err) {
                  if (err && err.message && (
                    err.message.includes('id property') ||
                    err.message.includes('memoize') ||
                    err.message.includes('undefined data') ||
                    err.message.includes('called with undefined')
                  )) {
                    return undefined;
                  }
                  throw err;
                }
              };
              safeFn.__safeShielded = true;
              try {
                mod[k] = safeFn;
                count++;
              } catch (e) {}
            }
          }
        } catch (e) {}
      }

      try {
        if (typeof window.require === 'function') {
          const lidUtils = window.require('WAWebLidMigrationUtils');
          if (lidUtils && typeof lidUtils.toPn === 'function' && !lidUtils.toPn.__safeShielded) {
            const origToPn = lidUtils.toPn;
            const shieldedToPn = function(wid) {
              try {
                return origToPn.apply(this, arguments);
              } catch (e) {
                return wid;
              }
            };
            shieldedToPn.__safeShielded = true;
            lidUtils.toPn = shieldedToPn;
          }
        }
      } catch (e) {}

      // Blindagem definitiva para WAWebWamMsgUtils contra erro "Cannot read properties of undefined (reading 'remote')"
      try {
        if (typeof window.require === 'function') {
          const wamMod = window.require('WAWebWamMsgUtils');
          if (wamMod && typeof wamMod.getWamMessageType === 'function' && !wamMod.getWamMessageType.__safeShielded) {
            const origGetWamMessageType = wamMod.getWamMessageType;
            const shieldedWamMsgType = function(e) {
              if (!e) return 0;
              const remote = (e.id && e.id.remote) || e.remote || e.__x_id?.remote || e.to || e.from || (e.chat && e.chat.id);
              if (!e.id || !e.id.remote) {
                try {
                  return wamMod.getWamMessageTypeFor({
                    broadcastId: null,
                    isGroupMsg: remote ? (typeof remote.isGroup === 'function' ? remote.isGroup() : String(remote).includes('@g.us')) : false,
                    isStatus: remote ? (typeof remote.isStatus === 'function' ? remote.isStatus() : String(remote).includes('@broadcast')) : false,
                    remote: remote
                  });
                } catch (e2) {
                  return 0;
                }
              }
              try {
                return origGetWamMessageType.apply(this, arguments);
              } catch (err) {
                return 0;
              }
            };
            shieldedWamMsgType.__safeShielded = true;
            wamMod.getWamMessageType = shieldedWamMsgType;
          }

          if (wamMod && typeof wamMod.getWamAgentEngagementType === 'function' && !wamMod.getWamAgentEngagementType.__safeShielded) {
            const origAgent = wamMod.getWamAgentEngagementType;
            const shieldedAgent = function(e) {
              if (!e || !e.id || !e.id.remote) return 0;
              try {
                return origAgent.apply(this, arguments);
              } catch (err) {
                return 0;
              }
            };
            shieldedAgent.__safeShielded = true;
            wamMod.getWamAgentEngagementType = shieldedAgent;
          }

          if (wamMod && typeof wamMod.msgIsLid === 'function' && !wamMod.msgIsLid.__safeShielded) {
            const origLid = wamMod.msgIsLid;
            const shieldedLid = function(e, t, n) {
              if (!e || !e.id) return false;
              try {
                return origLid.apply(this, arguments);
              } catch (err) {
                return false;
              }
            };
            shieldedLid.__safeShielded = true;
            wamMod.msgIsLid = shieldedLid;
          }
        }
      } catch (e) {}

      // Blindagem definitiva para WAWebSendMsgRecordAction contra erro "Cannot read properties of undefined (reading 'remote')"
      try {
        if (typeof window.require === 'function') {
          const sendRecordMod = window.require('WAWebSendMsgRecordAction');
          if (sendRecordMod && !sendRecordMod._shielded) {
            const orig = sendRecordMod.sendMsgRecord;
            sendRecordMod.sendMsgRecord = function(t) {
              try {
                const target = (t && t.msg) ? t.msg : t;
                if (target && (!target.id || !target.id.remote)) {
                  const remote = target.to || (target.chat && target.chat.id);
                  if (!target.id) target.id = {};
                  if (remote) target.id.remote = remote;
                }
                return orig.call(this, target);
              } catch(e) {
                return orig.apply(this, arguments);
              }
            };
            sendRecordMod._shielded = true;
          }
        }
      } catch (e) {}

      return { success: true, count };
    });
  } catch (err) {
    return false;
  }
}

// Garante a presença do objeto WWebJS e de suas funções (getChat, sendMessage, etc.)
async function ensureWWebJSInjected(page) {
  if (!page || page.isClosed()) return false;
  try {
    const isReady = await page.evaluate(() => {
      return typeof window.WWebJS?.getChat === 'function' && typeof window.WWebJS?.sendMessage === 'function';
    }).catch(() => false);

    if (!isReady) {
      console.log('🔄 [WWebJS Bridge] Injetando LoadUtils no WhatsApp Web...');
      await page.evaluate(LoadUtils);
      if (typeof injectSafeGetterShield === 'function') {
        await injectSafeGetterShield(page);
      }
    }
    return true;
  } catch (err) {
    console.warn('⚠️ [WWebJS Bridge] Erro ao injetar LoadUtils:', err.message);
    return false;
  }
}

async function initWhatsAppClient(forceClean = false, phoneNumber = null, forceReconnect = false) {
  if (isInitializingWhatsApp) {
    console.log('⏳ [WhatsApp] Inicialização já em andamento, aguardando término...');
    return;
  }
  isInitializingWhatsApp = true;

  try {
    if (waClient) {
      // Se não é forceClean nem forceReconnect, só ignora se a página estiver COMPROVADAMENTE viva
      if (waStatus === 'ready' && !forceClean && !forceReconnect) {
        try {
          if (waClient.pupPage && !waClient.pupPage.isClosed() && waClient.pupBrowser?.isConnected()) {
            const aliveCheck = await waClient.pupPage.evaluate(() => 1 + 1).catch(() => null);
            if (aliveCheck === 2) {
              return;
            }
          }
        } catch (e) {}
      }

      console.log('🛑 [WhatsApp] Fechando instância anterior do cliente...');
      waStatus = 'disconnected';
      try {
        const clientToClose = waClient;
        waClient = null;
        await Promise.race([
          clientToClose.destroy(),
          new Promise(r => setTimeout(r, 4000))
        ]).catch(() => {});
      } catch (e) {}
    }

    // No Linux, se for forceReconnect ou forceClean, mata processos zumbis do Chrome vinculados à sessão
    if (process.platform === 'linux') {
      try {
        execSync("pkill -9 -f 'chrome.*\\.wwebjs_auth' || true", { stdio: 'ignore' });
      } catch (e) {}
    }

    // Aguarda liberação graciosa de arquivos pelo Chromium
    await new Promise(r => setTimeout(r, 1000));

    // Se ainda restou PID anterior, encerra graciosamente
    if (currentBrowserPid) {
      try {
        process.kill(currentBrowserPid);
      } catch (e) {}
      currentBrowserPid = null;
    }

    const authDir = path.join(__dirname, '.wwebjs_auth');
    
    if (forceClean && fs.existsSync(authDir)) {
      try {
        console.log('🧹 [Sessão Limpa] Pasta de autenticação reiniciada.');
        await new Promise(r => setTimeout(r, 1500));
        fs.rmSync(authDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
      } catch (e) {
        console.warn('Aviso ao remover pasta de autenticação:', e.message);
      }
    }

    // Limpa apenas arquivos de trava de processo órfão (sem afetar dados de sessão)
    cleanStaleLocks(authDir);

    waStatus = 'authenticating';
    lastWaError = null;
    qrCodeDataUrl = null;
    pairingCode = null;
    const cleanPhone = phoneNumber ? sanitizePhoneNumber(phoneNumber) : null;
    const execPath = getBrowserExecutable();

    // Se ficar travado em 'authenticating' por mais de 180 segundos sem emitir QR ou código, tenta reiniciar suavemente
    if (authHangTimeout) clearTimeout(authHangTimeout);
    authHangTimeout = setTimeout(() => {
      if (waStatus === 'authenticating' && !qrCodeDataUrl && !pairingCode) {
        console.warn('⚠️ [Aviso] Navegador demorou mais de 180s para iniciar. Tentando reconectar suavemente...');
        initWhatsAppClient(false, null).catch(() => {});
      }
    }, 180000);

    const clientOptions = {
      authStrategy: new LocalAuth({ dataPath: authDir }),
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
      puppeteer: {
        headless: true,
        executablePath: execPath,
        protocolTimeout: 180000,
        args: [
          '--no-sandbox',
          '--disable-setuid-sandbox',
          '--disable-gpu',
          '--disable-dev-shm-usage',
          '--disable-accelerated-2d-canvas',
          '--disable-background-timer-throttling',
          '--disable-backgrounding-occluded-windows',
          '--disable-renderer-backgrounding',
          '--no-first-run',
          '--js-flags=--max-old-space-size=512'
        ],
      },
    };

    waClient = new Client(clientOptions);

    waClient.on('error', (err) => {
      console.error('⚠️ [WhatsApp Client Error capturado]:', err?.message || err);
    });

    waClient.on('code', (code) => {
      if (authHangTimeout) clearTimeout(authHangTimeout);
      console.log('\n======================================================');
      console.log(`📱 CÓDIGO DE PAREAMENTO DO WHATSAPP: ${code}`);
      console.log('======================================================');
      console.log('👉 No celular: WhatsApp > Aparelhos conectados > Conectar um aparelho');
      console.log('👉 Toque em: "Conectar com número de telefone"');
      console.log(`👉 Digite o código de 8 dígitos: ${code}\n`);
      pairingCode = code;
      waStatus = 'code_ready';
    });

    waClient.on('qr', async (qr) => {
      if (authHangTimeout) clearTimeout(authHangTimeout);
      console.log('\n======================================================');
      console.log('📱 ESCANEIE O QR CODE ABAIXO COM O SEU WHATSAPP:');
      console.log('======================================================\n');
      QRCode.toString(qr, { type: 'terminal', small: true }, (err, str) => {
        if (!err && str) console.log(str);
      });
      console.log('\n💡 Ou acesse o painel visual em: http://localhost:3001');
      console.log('======================================================\n');
      waStatus = 'qr_ready';
      try {
        qrCodeDataUrl = await QRCode.toDataURL(qr, { margin: 2, scale: 6 });
      } catch (e) {
        console.error('Erro ao gerar imagem do QR Code:', e.message);
      }

      // Se o usuário solicitou pareamento por telefone, solicita agora com proteção contra limites da Meta
      if (cleanPhone && !pairingCode) {
        try {
          console.log(`📱 [WhatsApp] Solicitando código de pareamento para o número: +${cleanPhone}...`);
          const code = await waClient.requestPairingCode(cleanPhone, true);
          if (code) {
            console.log('\n======================================================');
            console.log(`📱 CÓDIGO DE PAREAMENTO GERADO: ${code}`);
            console.log('======================================================\n');
            pairingCode = code;
            waStatus = 'code_ready';
            lastWaError = null;
          }
        } catch (pairErr) {
          console.warn('⚠️ [WhatsApp] Pareamento por número limitado pelo WhatsApp:', pairErr?.name || pairErr?.message || pairErr);
          lastWaError = 'O WhatsApp limitou temporariamente solicitações por SMS/número para esta conta. Conecte escaneando o QR Code abaixo com a câmera!';
          waStatus = 'qr_ready';
        }
      }
    });

    waClient.on('ready', async () => {
      if (authHangTimeout) {
        clearTimeout(authHangTimeout);
        authHangTimeout = null;
      }
      pairingCode = null;
      try {
        currentBrowserPid = waClient?.pupBrowser?.process()?.pid || null;
      } catch (e) {}
      console.log('✅ WhatsApp Web Conectado e Pronto!');
      waStatus = 'ready';
      lastWaError = null;
      qrCodeDataUrl = null;

      // Ativa proteção nativa de getters e blindagem contra erros de memoize
      try {
        if (waClient.pupPage) {
          await ensureWWebJSInjected(waClient.pupPage);
          await injectSafeGetterShield(waClient.pupPage);
        }
      } catch (e) {
        console.warn('Aviso: Não foi possível injetar LoadUtils/protectGetters:', e.message);
      }

    // Pré-carrega grupos após sincronização inicial e retoma postagens automáticas (Modo 24/7)
    setTimeout(async () => {
      await safeGetGroups().catch(() => {});

      if (autoPostConfig.isActive && (autoPostConfig.targetGroupId || autoPostConfig.targetGroupName)) {
        if (!isAutoPosting) {
          console.log(`🚀 [Modo 24/7] Retomando postagens automáticas para o grupo: "${autoPostConfig.targetGroupName || autoPostConfig.targetGroupId}"`);
          isAutoPosting = true;
          dispatchNextDeal();
        }
      }
    }, 4000);
  });

  waClient.on('authenticated', () => {
    console.log('🔐 Sessão do WhatsApp Autenticada. Sincronizando mensagens...');
    if (authHangTimeout) {
      clearTimeout(authHangTimeout);
      authHangTimeout = null;
    }
    waStatus = 'authenticating';
  });

  waClient.on('auth_failure', (msg) => {
    if (authHangTimeout) {
      clearTimeout(authHangTimeout);
      authHangTimeout = null;
    }
    console.warn('⚠️ Falha de autenticação no WhatsApp:', msg);
    waStatus = 'disconnected';
    qrCodeDataUrl = null;
  });

  waClient.on('disconnected', (reason) => {
    if (authHangTimeout) {
      clearTimeout(authHangTimeout);
      authHangTimeout = null;
    }
    console.log('⚠️ WhatsApp Desconectado:', reason);
    lastWaError = `Desconectado (${reason})`;
    waStatus = 'disconnected';
    qrCodeDataUrl = null;

    // Se a desconexão ocorreu e a automação está ativa ou foi timeout/navegação/conflito,
    // Reconecta automaticamente de forma suave mantendo a integridade da sessão salva
    const isExplicitUserStop = !autoPostConfig?.isActive && reason === 'LOGOUT';
    
    if (reason === 'LOGOUT') {
      console.warn('⚠️ [WhatsApp] Sessão foi finalizada no dispositivo (LOGOUT). Reinicializando com a versão mais recente...');
    }

    console.log(`🔄 [Auto-Reconexão 24/7] Tentando restaurar conexão do WhatsApp em 8 segundos (motivo: ${reason || 'Desconhecido'})...`);
    setTimeout(() => {
      initWhatsAppClient(false).catch(err => {
        console.error('Erro na auto-reconexão do WhatsApp:', err.message);
      });
    }, 8000);
  });

    try {
      await waClient.initialize();
    } catch (err) {
      console.error('Erro ao inicializar WhatsApp Client:', err.message);
      lastWaError = `Erro inicialização: ${err.message}`;
      waStatus = 'disconnected';
      waClient = null;
    }
  } finally {
    isInitializingWhatsApp = false;
  }
}

// ==========================================================
// MOTOR DE CONEXÃO CONTÍNUA 24/7 (HEARTBEAT & WATCHDOG)
// ==========================================================

let heartbeatInterval = null;
let watchdogInterval = null;
let lastDailyRecycleDate = null;
let isWatchdogReconnecting = false;
let watchdogConsecutiveFailures = 0;

// 1. Pulso Heartbeat Ativo: mantém presença online e WebSocket vivos na Meta (evita desconexão por inatividade)
async function sendKeepAlivePulse() {
  if (!waClient || waStatus !== 'ready') return;
  try {
    // 1. Marca presença online ativa no WhatsApp Web via API oficial
    if (typeof waClient.sendPresenceAvailable === 'function') {
      await waClient.sendPresenceAvailable().catch(() => {});
    }

    // 2. Mantém o contexto do Puppeteer aquecido com evento seguro e ping leve
    if (waClient.pupPage && !waClient.pupPage.isClosed()) {
      await waClient.pupPage.evaluate(() => {
        try {
          window.dispatchEvent(new Event('focus'));
          if (document.body) {
            document.body.dataset.lastPulse = String(Date.now());
          }
        } catch (e) {}
      }).catch(() => {});
    }
  } catch (e) {}
}

// 2. Watchdog Cão de Guarda: vigia a conexão e reconecta suavemente se cair
async function runWatchdogCheck() {
  if (isWatchdogReconnecting || isInitializingWhatsApp || waStatus === 'authenticating' || waStatus === 'qr_ready' || waStatus === 'code_ready') return;

  // Se o envio automático está ativo mas a conexão caiu completamente para 'disconnected'
  if (autoPostConfig?.isActive && waStatus === 'disconnected') {
    console.warn('⚠️ [Watchdog 24/7] Conexão do WhatsApp caiu em segundo plano. Restaurando sessão salva...');
    isWatchdogReconnecting = true;
    try {
      await initWhatsAppClient(false, null, true);
    } finally {
      setTimeout(() => { isWatchdogReconnecting = false; }, 15000);
    }
    return;
  }

  // Se está em status 'ready', verifica se a conexão real ainda responde
  if (waStatus === 'ready' && waClient) {
    try {
      // 1. Verifica se a página do Puppeteer ainda existe e está aberta
      if (!waClient.pupPage || waClient.pupPage.isClosed() || !waClient.pupBrowser || !waClient.pupBrowser.isConnected()) {
        watchdogConsecutiveFailures++;
        if (watchdogConsecutiveFailures >= 2) {
          console.warn('⚠️ [Watchdog 24/7] Página ou processo do WhatsApp fechado. Reiniciando sessão...');
          watchdogConsecutiveFailures = 0;
          isWatchdogReconnecting = true;
          waStatus = 'disconnected';
          try {
            await initWhatsAppClient(false, null, true);
          } finally {
            setTimeout(() => { isWatchdogReconnecting = false; }, 20000);
          }
        }
        return;
      }

      // 2. Checagem leve de vivacidade do Chromium (evaluate simples não trava)
      const isAlive = await withTimeout(
        waClient.pupPage.evaluate(() => true).catch(() => false),
        10000,
        'Timeout browser alive'
      ).catch(() => false);

      if (!isAlive) {
        watchdogConsecutiveFailures++;
        console.warn(`⚠️ [Watchdog 24/7] Navegador não respondeu ao ping (${watchdogConsecutiveFailures}/3)`);
        if (watchdogConsecutiveFailures >= 3) {
          watchdogConsecutiveFailures = 0;
          console.warn('🔄 [Watchdog 24/7] 3 falhas consecutivas de resposta confirmadas. Restaurando conexão...');
          isWatchdogReconnecting = true;
          waStatus = 'disconnected';
          try {
            await initWhatsAppClient(false, null, true);
          } finally {
            setTimeout(() => { isWatchdogReconnecting = false; }, 20000);
          }
        }
        return;
      }

      // 3. Se a página está viva, consulta o estado do WhatsApp
      const state = await withTimeout(waClient.getState(), 15000, 'Timeout getState').catch(() => 'BUSY');

      if (state === 'CONNECTED' || state === 'PAIRING' || state === 'RESUMING' || state === 'BUSY') {
        // BUSY/Timeout no getState indica WhatsApp ocupado com processamento/sincronização, NÃO queda
        watchdogConsecutiveFailures = 0;
        return;
      }

      if (state === 'UNPAIRED' || state === 'CONFLICT' || state === 'DISCONNECTED') {
        watchdogConsecutiveFailures++;
        console.warn(`⚠️ [Watchdog 24/7] Checagem de estado anômala (${watchdogConsecutiveFailures}/4): "${state}"`);

        // Só reconecta se houver 4 falhas consecutivas comprovadas
        if (watchdogConsecutiveFailures >= 4) {
          watchdogConsecutiveFailures = 0;
          console.warn(`🔄 [Watchdog 24/7] 4 falhas consecutivas confirmadas no estado "${state}". Restaurando conexão com sessão salva...`);
          isWatchdogReconnecting = true;
          try {
            await initWhatsAppClient(false);
          } finally {
            setTimeout(() => { isWatchdogReconnecting = false; }, 20000);
          }
        }
      } else {
        watchdogConsecutiveFailures = 0;
      }
    } catch (e) {
      // Exceções transitórias não quebram o ciclo
    }
  }
}

// Inicializa os motores em background se ainda não estiverem ativos
function startKeepAliveEngine() {
  if (!heartbeatInterval) {
    heartbeatInterval = setInterval(sendKeepAlivePulse, 40000); // Heartbeat reforçado a cada 40s (mantém socket TCP/NAT sempre aberto)
  }
  if (!watchdogInterval) {
    watchdogInterval = setInterval(runWatchdogCheck, 45000); // Checagem cão de guarda a cada 45s
  }
  console.log('🛡️ [Motor 24/7] Heartbeat ativo e Watchdog de reconexão automática inicializados.');
}

// Busca grupos de forma ultra rápida e leve diretamente do Store do Chromium (sem serializar conversas pesadas)
async function safeGetGroups() {
  if (!waClient || waStatus !== 'ready') return cachedGroups;

  try {
    if (waClient.pupPage) {
      const storeGroups = await withTimeout(waClient.pupPage.evaluate(() => {
        try {
          const collections = window.require('WAWebCollections');
          const chatModels = collections?.Chat?.getModelsArray?.() || [];
          const result = [];
          for (const c of chatModels) {
            const id = c.id?._serialized || (c.id ? c.id.toString() : '');
            if (id.endsWith('@g.us') || c.isGroup || c.id?.server === 'g.us') {
              result.push({
                id: id,
                name: c.formattedTitle || c.name || 'Grupo sem nome'
              });
            }
          }
          return result;
        } catch (e) {
          return [];
        }
      }), 10000, 'Timeout ao ler grupos do Store');

      if (storeGroups && storeGroups.length > 0) {
        const map = new Map();
        cachedGroups.forEach(item => map.set(item.id, item));
        storeGroups.forEach(item => map.set(item.id, item));
        cachedGroups = Array.from(map.values());
        return cachedGroups;
      }
    }
  } catch (err) {
    console.warn('Aviso ao sincronizar lista de grupos:', err.message);
  }

  return cachedGroups;
}

// Localiza um grupo específico por nome, link de convite ou ID direto
async function findGroup(query) {
  if (!waClient || waStatus !== 'ready' || !query) return null;
  const raw = query.trim();

  // 1. Link de convite do WhatsApp (ex: https://chat.whatsapp.com/ABCDEF12345)
  const inviteMatch = raw.match(/chat\.whatsapp\.com\/([A-Za-z0-9_-]+)/i);
  if (inviteMatch) {
    const code = inviteMatch[1];
    try {
      const inviteInfo = await waClient.getInviteInfo(code);
      if (inviteInfo) {
        const id = inviteInfo.id?._serialized || inviteInfo.id;
        const name = inviteInfo.subject || inviteInfo.name || 'Grupo via Link';
        const groupObj = { id, name };
        if (!cachedGroups.some(g => g.id === id)) cachedGroups.unshift(groupObj);
        return groupObj;
      }
    } catch (e) {
      try {
        const joinedId = await waClient.acceptInvite(code);
        if (joinedId) {
          const groupObj = { id: joinedId, name: 'Grupo via Convite' };
          if (!cachedGroups.some(g => g.id === joinedId)) cachedGroups.unshift(groupObj);
          return groupObj;
        }
      } catch (err2) {
        console.warn('Erro ao processar convite:', err2.message);
      }
    }
  }

  // 2. Já é um ID do WhatsApp direto
  if (raw.includes('@g.us')) {
    const inCache = cachedGroups.find(g => g.id === raw);
    if (inCache) return inCache;
    const groupObj = { id: raw, name: raw };
    cachedGroups.unshift(groupObj);
    return groupObj;
  }

  // 3. Busca por nome (sem acentos, case-insensitive)
  const clean = raw.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

  // Primeiro no cache
  const fromCache = cachedGroups.find(g => {
    const gClean = (g.name || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return gClean.includes(clean);
  });
  if (fromCache) return fromCache;

  // Depois atualizando a lista completa
  const allGroups = await safeGetGroups();
  const matched = allGroups.find(g => {
    const gClean = (g.name || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return gClean.includes(clean);
  });
  if (matched) return matched;

  // 4. Busca direta no Store do Chromium por qualquer correspondência de título
  if (waClient.pupPage) {
    try {
      const storeMatch = await waClient.pupPage.evaluate((searchTerm) => {
        try {
          const collections = window.require('WAWebCollections');
          const chatModels = collections?.Chat?.getModelsArray?.() || [];
          for (const c of chatModels) {
            const id = c.id?._serialized || '';
            if (id.endsWith('@g.us') || c.isGroup) {
              const title = (c.formattedTitle || c.name || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
              if (title.includes(searchTerm)) {
                return { id, name: c.formattedTitle || c.name };
              }
            }
          }
        } catch (e) {}
        return null;
      }, clean);

      if (storeMatch) {
        if (!cachedGroups.some(g => g.id === storeMatch.id)) cachedGroups.unshift(storeMatch);
        return storeMatch;
      }
    } catch (e) {}
  }

  return null;
}

// Gera a URL mais curta e limpa oficial do Mercado Livre (ex: /p/MLB... ou produto.mercadolivre.com.br/MLB-...)
function cleanMercadoLivreUrl(url) {
  if (!url) return '';
  try {
    const u = new URL(url);
    // 1. Se for produto de catálogo /p/MLB...
    const pMatch = u.pathname.match(/\/p\/(MLB\d+)/i);
    if (pMatch) {
      return `https://www.mercadolivre.com.br/p/${pMatch[1].toUpperCase()}`;
    }

    // 2. Se for produto universal /up/MLBU...
    const upMatch = u.pathname.match(/\/up\/(MLBU?\d+)/i);
    if (upMatch) {
      return `${u.origin}${u.pathname}`;
    }

    // 3. Se for produto padrão com código MLB-...
    const mlbMatch = u.pathname.match(/(MLB-?\d+)/i);
    if (mlbMatch) {
      const cleanId = mlbMatch[1].toUpperCase();
      return `https://produto.mercadolivre.com.br/${cleanId}`;
    }

    // 4. Fallback: URL limpa sem query strings poluídas
    return `${u.origin}${u.pathname}`;
  } catch (e) {
    const match = url.match(/\/p\/(MLB\d+)/i) || url.match(/(MLB-?\d+)/i);
    if (match) {
      return match[1].toUpperCase().startsWith('MLB') && !match[1].includes('-')
        ? `https://www.mercadolivre.com.br/p/${match[1].toUpperCase()}`
        : `https://produto.mercadolivre.com.br/${match[1].toUpperCase()}`;
    }
    return url.split('?')[0];
  }
}

// Baixa a imagem do produto em alta resolução e formato JPEG oficial para WhatsApp
async function getProductMedia(imageUrl, productLink) {
  let targetUrl = (imageUrl || '').split('?')[0].trim();
  if (targetUrl.startsWith('http://')) targetUrl = targetUrl.replace('http://', 'https://');

  // Se não veio imagem ou veio placeholder, tenta extrair da página do produto
  if (!targetUrl || targetUrl.includes('logo__large_plus') || targetUrl.startsWith('data:')) {
    if (productLink) {
      try {
        const pageRes = await axios.get(productLink, {
          timeout: 7000,
          headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' }
        });
        const match = pageRes.data?.match(/https:\/\/http2\.mlstatic\.com\/D_[^"'\s]+\.(?:jpg|jpeg|webp)/i);
        if (match) targetUrl = match[0].split('?')[0].trim();
      } catch (e) {}
    }
  }

  if (!targetUrl || targetUrl.includes('logo__large_plus') || targetUrl.startsWith('data:')) {
    console.warn('⚠️ Foto não encontrada para o produto.');
    return null;
  }

  // Prepara variações com preferência absoluta para JPEG em alta definição (-O.jpg)
  const candidates = [
    targetUrl.replace(/\.webp$/i, '.jpg').replace(/-[A-Z]{1,2}\.jpg$/i, '-O.jpg'),
    targetUrl.replace(/\.webp$/i, '.jpg'),
    targetUrl
  ];

  for (const candidate of candidates) {
    try {
      const res = await axios.get(candidate, {
        responseType: 'arraybuffer',
        timeout: 9000,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          'Accept': 'image/jpeg,image/png,image/*;q=0.9'
        }
      });

      const buf = Buffer.from(res.data);
      if (buf.length < 3000) continue; // muito pequeno ou erro/placeholder

      // Verificação de assinaturas válidas de imagens reais
      const isJpeg = buf[0] === 0xFF && buf[1] === 0xD8;
      const isPng = buf[0] === 0x89 && buf[1] === 0x50;
      const isWebp = buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46; // RIFF

      let contentType = 'image/jpeg';
      let filename = 'produto.jpg';

      if (isJpeg) {
        contentType = 'image/jpeg';
        filename = 'produto.jpg';
      } else if (isPng) {
        contentType = 'image/png';
        filename = 'produto.png';
      } else if (isWebp) {
        contentType = 'image/webp';
        filename = 'produto.webp';
      } else {
        // Se não for JPEG/PNG/WebP (ex: GIF ou HTML de erro), descarta esse candidato
        continue;
      }

      const base64Data = buf.toString('base64');
      return new MessageMedia(contentType, base64Data, filename);
    } catch (err) {}
  }

  return null;
}

function buildAffiliateLink(rawUrl, tag = autoPostConfig.affiliateTag, tool = autoPostConfig.affiliateTool) {
  let link = cleanMercadoLivreUrl(rawUrl);
  const effectiveTag = (tag && tag.trim()) ? tag.trim() : (autoPostConfig.affiliateTag || 'givi713407');
  const effectiveTool = (tool && String(tool).trim()) ? String(tool).trim() : (autoPostConfig.affiliateTool || '23610538');

  if (effectiveTag.startsWith('http')) {
    return effectiveTag;
  }

  const sep = link.includes('?') ? '&' : '?';
  // Garante tanto matt_tool (numérico) quanto matt_word (tag) para contabilizar métricas oficiais
  return `${link}${sep}matt_tool=${encodeURIComponent(effectiveTool)}&matt_word=${encodeURIComponent(effectiveTag)}`;
}

function cleanShortTitle(rawTitle, maxChars = 80) {
  if (!rawTitle) return '';
  let t = rawTitle.trim();

  // 1. Remove termos comuns de spam e palavras redundantes de vendedor
  t = t.replace(/\b(original|oficial|novo|lacrado|garantia|com nota fiscal|c\/\s*nf|com nf|envio r[aá]pido|envio imediato|frete gr[aá]tis|chegar[aá] gr[aá]tis|pronta entrega|promo[cç][aã]o|lan[cç]amento|imperd[ií]vel|qualidade premium|o melhor|compre j[aá]|black friday|oferta)\b/gi, '');

  // 2. Remove especificações excessivas que sobrecarregam o anúncio
  t = t.replace(/\b(câmera tripla|camera tripla|câmera quádrupla|selfie de \d+mp|super amoled|bateria \d+mah|processador|recursos ai|tecnologia alemã|embalado à vácuo|firmeza ideal|suporte confortável|sensação inércia|precursor da testosterona)\b.*/gi, '');

  // 3. Normaliza pontuações e espaços
  t = t.replace(/\s*[-–|/\\+]\s*[-–|/\\+]+/g, ' - ');
  t = t.replace(/\s+/g, ' ').trim();

  // 4. Se tiver hífen/traço, avalia se a primeira parte já for bem informativa (mínimo 30 caracteres)
  if (t.includes(' - ') || t.includes(' – ')) {
    const parts = t.split(/\s*[-–]\s*/);
    if (parts[0].length >= 30 && parts[0].length <= maxChars) {
      t = parts[0];
    }
  }

  // 5. Se ultrapassar o limite, corta na última palavra completa
  if (t.length > maxChars) {
    const truncated = t.slice(0, maxChars);
    const lastSpace = truncated.lastIndexOf(' ');
    if (lastSpace > 25) {
      t = truncated.slice(0, lastSpace).trim();
    } else {
      t = truncated.trim();
    }
  }

  // 6. Limpa pontuação, barras ou preposição/letra solta no fim (ex: "p/", "p", "c/", "de")
  t = t.replace(/[\s,\-–|/\\:]+$/, '').trim();
  t = t.replace(/\s+(de|do|da|dos|das|com|c\/|c|para|pra|p\/|p|em|no|na|nos|nas|por|sem|e|a|o|cor)\b$/i, '').trim();

  // 7. Capitalização refinada (Title Case limpo)
  t = t.split(' ').map((word, idx) => {
    const lower = word.toLowerCase();
    if (idx > 0 && ['de', 'do', 'da', 'dos', 'das', 'com', 'c/', 'para', 'pra', 'p/', 'e', 'em', 'no', 'na', 'nos', 'nas', 'por', 'sem', 'a', 'o'].includes(lower)) {
      return lower;
    }
    if (/^(\d+gb|\d+tb|\d+ram|\d+k|5g|4g|tws|tv|led|usb|hdmi|fps\d+|mlb|d28|bt|pro|max|ultra|ip67|pan\/tilt)$/i.test(word)) {
      return word.toUpperCase();
    }
    if (word.length <= 1) return word.toUpperCase();
    return word.charAt(0).toUpperCase() + word.slice(1);
  }).join(' ');

  return t;
}

// Gerador de ganchos humanizados e em harmonia exata com o item anunciado
function getHarmonizedItemHook(product) {
  if (!product) return '👀 Garimpo com ótimo preço no Mercado Livre:';
  const text = `${product.title || ''} ${product.category || ''}`.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

  // 1. Fones e Fones de Ouvido (Apenas se FOR realmente fone/headset/earbuds - NUNCA bluetooth genérico!)
  if (/\b(fone de ouvido|fones de ouvido|headphone|headset|earphone|airdot|tws|earbuds|airpod|galaxy buds)\b/.test(text)) {
    const hooks = [
      '🎧 Fone no precinho pro treino e dia a dia:',
      '🎧 Pra quem curte ouvir música ou podcast:',
      '🎧 Achadinho de fone com ótimo custo-benefício:'
    ];
    return hooks[Math.floor(Math.random() * hooks.length)];
  }

  // 2. Caixas de Som e Áudio Portátil (Apenas se for caixa de som/soundbar)
  if (/\b(caixa de som|caixinha de som|soundbar|jbl boombox|jbl go|jbl flip|jbl charge|caixa amplificada)\b/.test(text)) {
    const hooks = [
      '🔊 Caixinha de som potente com ótimo desconto hoje:',
      '🔊 Pra curtir um som com os amigos ou em casa:'
    ];
    return hooks[Math.floor(Math.random() * hooks.length)];
  }

  // 3. Smartwatch e Relógios Inteligentes
  if (/\b(smartwatch|smart watch|relogio inteligente|smartband|smart band|galaxy watch|apple watch|amazfit|huawei band)\b/.test(text)) {
    const hooks = [
      '⌚ Smartwatch com valor que despencou hoje:',
      '⌚ Pra monitorar saúde e treinos no precinho:'
    ];
    return hooks[Math.floor(Math.random() * hooks.length)];
  }

  // 4. Celulares e Smartphones
  if (/\b(smartphone|celular|iphone|galaxy s\d|galaxy a\d|galaxy z|redmi|xiaomi|poco\b|motorola edge|moto g\d)\b/.test(text)) {
    const hooks = [
      '📱 Pra quem tava precisando trocar de celular:',
      '📱 Smartphone com ótimo preço no Mercado Livre hoje:'
    ];
    return hooks[Math.floor(Math.random() * hooks.length)];
  }

  // 5. Carregadores, Cabos e Power Banks
  if (/\b(power bank|powerbank|carregador portatil|carregador turbo|carregador por inducao|cabo usb|cabo tipo c|cabo lightning)\b/.test(text)) {
    const hooks = [
      '🔋 Acessório que salva o dia com preço camarada:',
      '⚡ Pra nunca ficar sem bateria, olha esse preço:'
    ];
    return hooks[Math.floor(Math.random() * hooks.length)];
  }

  // 6. Informática e Setup
  if (/\b(notebook|laptop|macbook)\b/.test(text)) {
    return '💻 Notebook com ótimo custo-benefício pra estudo e trabalho:';
  }
  if (/\b(monitor\b|monitor gamer)\b/.test(text)) {
    return '🖥️ Monitor com ótimo desconto hoje:';
  }
  if (/\b(mouse sem fio|mouse gamer|teclado mecanico|teclado sem fio|mousepad|teclado e mouse)\b/.test(text)) {
    return '💻 Ótimo pro setup ou home office no precinho:';
  }
  if (/\b(ssd|memoria ram|nvme|placa de video)\b/.test(text)) {
    return '⚡ Upgrade pro seu computador/notebook com desconto:';
  }

  // 7. Games (Consoles e Periféricos dedicados - não confundir com controle remoto!)
  if (/\b(ps5|playstation|xbox series|nintendo switch|videogame|video game)\b/.test(text)) {
    return '🎮 Galera gamer, olha esse preço no ML hoje:';
  }
  if (/\b(joystick|gamepad|controle para ps|controle para xbox|controle sem fio gamer)\b/.test(text)) {
    return '🎮 Periférico gamer com valor bem abaixo do padrão:';
  }

  // 8. Cozinha e Eletroportáteis
  if (/\b(air fryer|airfryer|fritadeira eletrica|fritadeira sem oleo)\b/.test(text)) {
    return '🍳 Air fryer no precinho pra facilitar na cozinha:';
  }
  if (/\b(cafeteira|liquidificador|batedeira|sanduicheira|micro-ondas|microondas|chaleira|grill|mixer|cooktop|panela de pressao eletrica)\b/.test(text)) {
    const hooks = [
      '🍳 Eletro muito prático que baixou o valor hoje:',
      '🍳 Pra facilitar na cozinha gastando pouco:'
    ];
    return hooks[Math.floor(Math.random() * hooks.length)];
  }
  if (/\b(panela|jogo de panelas|frigideira|faqueiro|jogo de pratos)\b/.test(text)) {
    return '🍽️ Utensílio de cozinha com ótimo desconto hoje:';
  }

  // 9. Ferramentas e Reparos
  if (/\b(parafusadeira|furadeira|martelete|esmerilhadeira|serra tico-tico|serra circular|politriz)\b/.test(text)) {
    return '🛠️ Ferramenta muito útil com ótimo desconto:';
  }
  if (/\b(maleta de ferramenta|kit de ferramenta|jogo de chave|jogo de soquete)\b/.test(text)) {
    return '🔧 Kit de ferramentas no precinho pra aproveitar:';
  }
  if (/\b(trena|multimetro|alicate|ferro de solda|nivel laser)\b/.test(text)) {
    return '🔧 Pra quem faz reparos em casa ou no trabalho:';
  }

  // 10. Calçados
  if (/\b(tenis|sapato|sapatenis|chinelo|sandalia|coturno|bota)\b/.test(text)) {
    const hooks = [
      '👟 Confortável pro dia a dia e com preço excelente:',
      '👟 Modelo confortável e com valor bem abaixo do padrão:'
    ];
    return hooks[Math.floor(Math.random() * hooks.length)];
  }

  // 11. Vestuário e Roupas
  if (/\b(camiseta|camisa|bermuda|calca|jaqueta|moletom|vestido|short|cueca|meia|blusa|suplex)\b/.test(text)) {
    return '👕 Achadinho de moda e vestuário no precinho hoje:';
  }

  // 12. Mochilas e Bolsas
  if (/\b(mochila|bolsa feminina|mala de viagem|carteira masculina|necessaire)\b/.test(text)) {
    return '🎒 Acessório muito prático com ótimo preço hoje:';
  }

  // 13. Casa, Limpeza e Organização
  if (/\b(mop|aspirador|rodo magico|desumidificador|umidificador)\b/.test(text)) {
    return '🏠 Muito prático pra limpeza e cuidados da casa:';
  }
  if (/\b(organizador|prateleira|varal|sapateira|cabideiro)\b/.test(text)) {
    return '🏠 Pra deixar a casa organizada gastando pouco:';
  }
  if (/\b(travesseiro|cortina|edredom|lencol|jogo de cama|toalha de banho|cobertor)\b/.test(text)) {
    return '🛏️ Conforto pra sua casa com valor reduzido hoje:';
  }

  // 14. Beleza e Cuidados Pessoais
  if (/\b(barbeador|maquina de cortar cabelo|aparador de pelos|aparador de barba)\b/.test(text)) {
    return '💈 Cuidado pessoal no precinho pra aproveitar hoje:';
  }
  if (/\b(secador de cabelo|prancha alisadora|chapinha|escova secadora|modelador de cachos)\b/.test(text)) {
    return '💇 Pra cuidar do cabelo com valor reduzido hoje:';
  }
  if (/\b(perfume|eau de parfum|eau de toilette|colonia)\b/.test(text)) {
    return '✨ Perfume com ótimo desconto no Mercado Livre:';
  }
  if (/\b(skincare|protetor solar|hidratante|maquiagem|batom|serum|creme facial)\b/.test(text)) {
    return '✨ Achadinho de beleza e cuidados no precinho:';
  }

  // 15. Fallback Seguro e Preciso (Nunca erra o produto anunciado!)
  const discountNum = parseInt((product.discount || '').replace(/\D/g, '')) || 0;
  if (product.coupon && product.coupon.trim()) {
    return '🎟️ Esse aqui tá com cupom ativo no Mercado Livre:';
  }
  if (discountNum >= 35) {
    return '🔥 Despencou o preço! Olha essa queda no Mercado Livre:';
  }
  const price = typeof product.price === 'number' ? product.price : parseFloat(String(product.price || '').replace(/[^\d.,]/g, '').replace(',', '.'));
  if (price && price < 100) {
    return '🏷️ Achadinho baratinho pra aproveitar hoje:';
  }
  return '👀 Garimpo com ótimo preço no Mercado Livre:';
}

// Valida se o cupom é REALMENTE aplicável ao item individual (e não um cupom de compra mínima de R$ 250+)
function getApplicableCoupon(price, couponStr) {
  if (!couponStr || typeof couponStr !== 'string' || !price || isNaN(price) || price <= 0) {
    return null;
  }

  const str = couponStr.trim();

  // Caso 1: Cupom em Porcentagem moderado (ex: "5% OFF", "10% OFF", "15% OFF")
  const pctMatch = str.match(/(\d{1,2})%\s*OFF/i);
  if (pctMatch) {
    const pct = parseInt(pctMatch[1], 10);
    // Cupons percentuais de até 25% comumente aplicam no próprio item
    if (pct > 0 && pct <= 25) {
      return str.replace(/^cupom\s*(de\s*)?/i, '').trim();
    }
    return null;
  }

  // Caso 2: Cupom em Reais Fixos (ex: "R$ 10 OFF", "R$ 15 OFF", "R$ 60 OFF")
  const fixedMatch = str.match(/R\$\s*([\d\.,]+)\s*(?:OFF)?/i);
  if (fixedMatch) {
    const amount = parseFloat(fixedMatch[1].replace(/\./g, '').replace(',', '.'));
    // REGRA DE SEGURANÇA: Se o cupom em Reais ultrapassar 20% do valor do produto
    // (ex: cupom de R$ 60 num produto de R$ 66), é 100% cupom de compra mínima de carrinho.
    // Só é aplicável a este produto avulso se o desconto for proporcional (<= 20% do preço)
    if (!isNaN(amount) && amount > 0 && amount <= (price * 0.20)) {
      return str.replace(/^cupom\s*(de\s*)?/i, '').trim();
    }
    // Desproporcional -> cupom de compra mínima coletiva -> omitido para não enganar o cliente
    return null;
  }

  // Caso 3: Código de cupom do anunciante (ex: "FASHION10", "MELI10")
  if (/^[A-Z0-9_-]{3,15}$/i.test(str)) {
    return str.trim();
  }

  return null;
}

async function formatAffiliateMessage(product, style, tag) {
  const link = buildAffiliateLink(product.link, tag);

  console.log(`🔗 Link de afiliado gerado (métricas oficiais ativas): ${link}`);

  // Título limpo e formatado em negrito no padrão exato solicitado
  const title = (product.title || '').trim();

  // Tratamento rigoroso de preços em formato brasileiro (R$ 1.299,00 ou R$ 4299)
  let rawPriceNum = 0;
  if (typeof product.price === 'number') {
    rawPriceNum = product.price;
  } else {
    const cleanStr = String(product.price || '').replace(/[^\d.,]/g, '');
    if (cleanStr.includes(',') && cleanStr.includes('.')) {
      rawPriceNum = parseFloat(cleanStr.replace(/\./g, '').replace(',', '.'));
    } else if (cleanStr.includes(',')) {
      rawPriceNum = parseFloat(cleanStr.replace(',', '.'));
    } else if (cleanStr.includes('.')) {
      const parts = cleanStr.split('.');
      if (parts[1] && parts[1].length === 3) {
        rawPriceNum = parseFloat(cleanStr.replace(/\./g, ''));
      } else {
        rawPriceNum = parseFloat(cleanStr);
      }
    } else {
      rawPriceNum = parseFloat(cleanStr);
    }
  }

  const formatBRL = (val) => `R$ ${Number(val || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const priceFormatted = formatBRL(rawPriceNum);

  // Desconto padronizado (ex: 46% OFF)
  let discountStr = (product.discount || '').trim();
  if (discountStr) {
    if (!discountStr.toUpperCase().includes('OFF') && !discountStr.includes('%')) {
      discountStr = `${discountStr}% OFF`;
    } else if (discountStr.includes('%') && !discountStr.toUpperCase().includes('OFF')) {
      discountStr = `${discountStr} OFF`;
    }
  }

  // Preço Antigo (REAL do anúncio do Mercado Livre - NUNCA inventado ou inflado)
  let rawOldNum = 0;
  if (product.oldPrice) {
    if (typeof product.oldPrice === 'number') {
      rawOldNum = product.oldPrice;
    } else {
      const cleanOld = String(product.oldPrice).replace(/[^\d.,]/g, '');
      if (cleanOld.includes(',') && cleanOld.includes('.')) rawOldNum = parseFloat(cleanOld.replace(/\./g, '').replace(',', '.'));
      else if (cleanOld.includes(',')) rawOldNum = parseFloat(cleanOld.replace(',', '.'));
      else rawOldNum = parseFloat(cleanOld);
    }
  }

  // Linha "De: ~R$ ...~" (apenas se existir preço anterior real do ML comprovado maior que o atual)
  let oldPriceLine = '';
  if (rawOldNum > rawPriceNum) {
    const oldPriceFormatted = formatBRL(rawOldNum);
    oldPriceLine = `❌ De: ~${oldPriceFormatted}~\n`;
    if (!discountStr) {
      const calculatedDisc = Math.round(((rawOldNum - rawPriceNum) / rawOldNum) * 100);
      discountStr = `${calculatedDisc}% OFF`;
    }
  }

  // Linha do Preço Atual + Desconto (indica 'no Pix' se a condição de melhor preço for Pix)
  const pixTag = product.isPix ? ' no Pix' : '';
  const priceLine = discountStr 
    ? `✅ Por apenas: *${priceFormatted}*${pixTag} (*${discountStr}*!)`
    : `✅ Por apenas: *${priceFormatted}*${pixTag}`;

  // Frete
  const isFreeShip = product.isFreeShipping || rawPriceNum >= 79;
  const seloFull = product.isFull ? ' ⚡ *Envio FULL*' : '';
  const freteLine = isFreeShip ? `📦 *Frete Grátis*${seloFull}` : `🚚 *Entrega Rápida ML*${seloFull}`;

  // Cupom (só adiciona caso tenha o nome do cupom em baixo)
  const cleanCoupon = parseCouponString(product.coupon);
  const couponSection = cleanCoupon ? `\n🎟️ Cupom: *${cleanCoupon}*` : '';

  // Formato oficial exato:
  // 🔥 *[Título]*
  // 
  // ❌ De: ~R$ ...~
  // ✅ Por apenas: *R$ ...* (*...% OFF*!)
  // 📦 *Frete Grátis* ⚡ *Envio FULL*
  // 
  // 👇 *Aproveite a promoção aqui:*
  // 🔗 [Link do ML]
  // 🎟️ Cupom: *[CÓDIGO]* (apenas se existir cupom legítimo)
  return `🔥 *${title}*\n\n${oldPriceLine}${priceLine}\n${freteLine}\n\n👇 *Aproveite a promoção aqui:*\n🔗 ${link}${couponSection}`;
}

function withTimeout(promise, ms = 35000, errorMsg = 'Operação expirou (timeout)') {
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(errorMsg)), ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timer));
}

// Disparo direto blindado no contexto do navegador WhatsApp Web com confirmação de transmissão de rede
async function sendPhotoWithCaptionDirectly(page, chatId, message, mediaData) {
  if (!page || page.isClosed()) {
    throw new Error('Navegador do WhatsApp Web não disponível.');
  }

  const result = await page.evaluate(async (targetChatId, captionText, mediaObj) => {
    try {
      // 1. Blindagem de WAWebSendMsgRecordAction contra erro "Cannot read properties of undefined (reading 'remote')"
      const sendRecordMod = window.require('WAWebSendMsgRecordAction');
      if (sendRecordMod && !sendRecordMod._shielded) {
        const orig = sendRecordMod.sendMsgRecord;
        sendRecordMod.sendMsgRecord = function(t) {
          try {
            const target = (t && t.msg) ? t.msg : t;
            if (target && (!target.id || !target.id.remote)) {
              const remote = target.to || (target.chat && target.chat.id);
              if (!target.id) target.id = {};
              if (remote) target.id.remote = remote;
            }
            return orig.call(this, target);
          } catch(e) {
            return orig.apply(this, arguments);
          }
        };
        sendRecordMod._shielded = true;
      }

      // 2. Localiza o chat de destino
      const chat = await window.WWebJS.getChat(targetChatId, { getAsModel: false });
      if (!chat) throw new Error('Chat não encontrado no WhatsApp Web: ' + targetChatId);

      // 3. Processa dados de mídia
      const mediaOptions = await window.WWebJS.processMediaData({
        mimetype: mediaObj.mimetype || 'image/jpeg',
        data: mediaObj.data,
        filename: mediaObj.filename || 'produto.jpg'
      }, {});
      mediaOptions.caption = captionText;

      // 4. Identificadores de usuário e nova MsgKey
      const { getMaybeMeLidUser, getMaybeMePnUser } = window.require('WAWebUserPrefsMeUser');
      const meUser = getMaybeMePnUser();
      const lidUser = getMaybeMeLidUser();
      const from = (chat.groupMetadata && chat.groupMetadata.isLidAddressingMode) ? lidUser : meUser;
      const participant = window.require('WAWebWidFactory').asUserWidOrThrow(from);
      const newId = await window.require('WAWebMsgKey').newId();
      const newMsgKey = new (window.require('WAWebMsgKey'))({
        from,
        to: chat.id,
        id: newId,
        participant,
        selfDir: 'out'
      });

      // 5. Constrói mensagem respeitando rigorosamente o schema do WhatsApp Web
      const msg = {
        id: newMsgKey,
        ack: 0,
        body: mediaOptions.preview,
        from,
        to: chat.id,
        author: participant,
        sender: participant,
        local: true,
        self: 'out',
        t: parseInt(new Date().getTime() / 1000),
        isNewMsg: true,
        type: 'image',
        ...(mediaOptions.toJSON ? mediaOptions.toJSON() : {}),
        caption: captionText,
        id: newMsgKey,
        from,
        to: chat.id,
        author: participant,
        sender: participant
      };

      if (mediaOptions && (mediaOptions.filehash || mediaOptions.mediaObject)) {
        try {
          msg.mediaObject = mediaOptions.mediaObject || window.require('WAWebMediaStorage').getOrCreateMediaObject(mediaOptions.filehash);
        } catch(e) {}
      }

      // 6. Envia e aguarda confirmação real do servidor do WhatsApp
      const [msgP, sendP] = window.require('WAWebSendMsgChatAction').addAndSendMsgToChat(chat, msg);
      await msgP;
      const sendRes = await sendP;

      const isOk = sendRes && (sendRes.messageSendResult === 'OK' || sendRes.status === 200);
      if (!isOk) {
        return {
          error: 'Resultado de envio não confirmado no WhatsApp Web: ' + JSON.stringify(sendRes)
        };
      }

      return {
        success: true,
        id: newMsgKey._serialized,
        ack: 1,
        sendRes
      };
    } catch (e) {
      return { error: e.message || String(e), stack: e.stack };
    }
  }, chatId, message, mediaData);

  if (result && result.error) {
    throw new Error(result.error);
  }
  return result;
}

// Envia oferta com foto e garantia total de transmissão de rede
async function sendProductOffer(chatId, message, media) {
  if (!waClient || waStatus !== 'ready') {
    throw new Error('WhatsApp não está pronto ou conectado.');
  }

  // Validação ativa de sessão logada antes do envio para evitar erros de ponte
  if (waClient.pupPage) {
    try {
      const isLoggedIn = await waClient.pupPage.evaluate(() => {
        try {
          const meMod = window.require('WAWebUserPrefsMeUser');
          const user = meMod?.getMaybeMeLidUser?.() || meMod?.getMaybeMePnUser?.() || meMod?.getMeUser?.();
          return !!user;
        } catch (e) {
          return false;
        }
      });
      if (!isLoggedIn) {
        console.warn('⚠️ [Sessão WhatsApp] A sessão do WhatsApp Web desconectou no celular.');
        waStatus = 'disconnected';
        throw new Error('Sessão do WhatsApp desconectada (necessário escanear QR Code).');
      }
    } catch (sessionErr) {
      if (sessionErr.message && sessionErr.message.includes('escanear QR Code')) {
        throw sessionErr;
      }
    }
  }

  // Assegura integridade da ponte WWebJS e blindagem de getters antes de preparar o envio
  if (waClient.pupPage) {
    try {
      await ensureWWebJSInjected(waClient.pupPage);
      await withTimeout(injectSafeGetterShield(waClient.pupPage), 5000, 'Getter shield timeout');
    } catch (e) {}
  }

  // 0. Simulação de presença humana (Anti-Bot / Anti-Ban)
  if (autoPostConfig.antiBot?.enabled !== false && autoPostConfig.antiBot?.typingSimulation !== false) {
    try {
      console.log(`🤖 [Anti-Bot] Simulando presença humana (abertura de conversa e digitação)...`);
      try {
        const chat = await waClient.getChatById(chatId).catch(() => null);
        if (chat) {
          await chat.sendSeen().catch(() => {});
          await chat.sendStateTyping().catch(() => {});
        }
      } catch (e) {}

      // Digitação realista entre 3.5s e 6.5s
      const typingMs = Math.floor(Math.random() * 3000) + 3500;
      await new Promise(r => setTimeout(r, typingMs));

      try {
        const chat = await waClient.getChatById(chatId).catch(() => null);
        if (chat) await chat.clearState().catch(() => {});
      } catch (e) {}
    } catch (presenceErr) {
      console.warn(`⚠️ [Anti-Bot] Aviso ao simular digitação: ${presenceErr.message}`);
    }
  }

  let sendResult = { success: false, hasImage: false };

  // 1. Envio da foto com a legenda da oferta de forma garantida
  if (!media) {
    throw new Error('Produto sem imagem validada. Descartando para não enviar sem foto.');
  }

  const mediaData = {
    mimetype: media.mimetype || 'image/jpeg',
    data: media.data,
    filename: media.filename || 'produto.jpg'
  };

  try {
    console.log(`📸 Enviando foto oficial do produto (${mediaData.mimetype}, ~${Math.round(mediaData.data.length * 0.75 / 1024)} KB) para ${chatId}...`);
    
    let directResult;
    if (waClient.pupPage && !waClient.pupPage.isClosed()) {
      directResult = await withTimeout(
        sendPhotoWithCaptionDirectly(waClient.pupPage, chatId, message, mediaData),
        45000,
        'Timeout ao enviar foto pelo WhatsApp Web'
      );
    } else {
      directResult = await withTimeout(
        waClient.sendMessage(chatId, media, { caption: message }),
        45000,
        'Timeout ao enviar foto pelo WhatsApp Web'
      );
    }

    console.log(`🎉 Oferta com FOTO enviada e confirmada na rede com sucesso para ${chatId}!`);
    sendResult = { success: true, hasImage: true, id: directResult?.id, ack: directResult?.ack };
    consecutiveMediaFailures = 0;
  } catch (mediaErr) {
    console.warn(`⚠️ Envio de foto encontrou erro/timeout no WhatsApp Web: ${mediaErr.message}`);
    console.error('DETALHES DO ERRO DE FOTO:', mediaErr.stack || mediaErr);
    // Retry da foto
    try {
      console.log(`🔄 Tentando reenvio da foto para ${chatId}...`);
      if (waClient.pupPage) {
        try {
          await ensureWWebJSInjected(waClient.pupPage);
          await withTimeout(injectSafeGetterShield(waClient.pupPage), 5000, 'Getter shield retry timeout');
        } catch (e) {}
      }
      await new Promise(r => setTimeout(r, 2500));
      
      let retryResult;
      if (waClient.pupPage && !waClient.pupPage.isClosed()) {
        retryResult = await withTimeout(
          sendPhotoWithCaptionDirectly(waClient.pupPage, chatId, message, mediaData),
          40000,
          'Timeout retry foto'
        );
      } else {
        retryResult = await withTimeout(
          waClient.sendMessage(chatId, media, { caption: message }),
          40000,
          'Timeout retry foto'
        );
      }

      console.log(`🎉 Oferta com FOTO reenviada e confirmada na rede com sucesso para ${chatId}!`);
      sendResult = { success: true, hasImage: true, id: retryResult?.id, ack: retryResult?.ack };
      consecutiveMediaFailures = 0;
    } catch (retryErr) {
      consecutiveMediaFailures = (consecutiveMediaFailures || 0) + 1;
      console.warn(`⚠️ [Mídia WhatsApp] Foto direta indisponível (${consecutiveMediaFailures}ª vez): ${retryErr.message}`);
      console.error('DETALHES DO RETRY ERRO:', retryErr.stack || retryErr);

      // NUNCA enviar oferta sem foto para o grupo! Se a foto falhou, aborta para que o robô selecione o próximo produto
      throw new Error(`Falha no envio da foto do produto: ${retryErr.message}`);
    }
  }

  // 3. Pausa humana de 1.5 a 2.5s após o envio
  await new Promise(r => setTimeout(r, Math.floor(Math.random() * 1000) + 1500));

  return sendResult;
}

// Localiza o chat de destino seja por ID, Link de Convite ou Nome aproximado
async function resolveTargetChat(groupId, groupName) {
  if (!waClient || waStatus !== 'ready') return null;

  // 1. Se temos groupId direto (@g.us ou @c.us), usa envio direto (evita carregar modelo pesado com erro de getters)
  if (groupId && (groupId.includes('@g.us') || groupId.includes('@c.us'))) {
    return {
      id: { _serialized: groupId },
      name: groupName || groupId,
      sendMessage: (content, opts) => waClient.sendMessage(groupId, content, opts)
    };
  }

  // 2. Busca pelo termo (pode ser nome, ID ou link de convite)
  const target = (groupName || groupId || '').trim();
  if (target) {
    const found = await findGroup(target);
    if (found && found.id) {
      return {
        id: { _serialized: found.id },
        name: found.name,
        sendMessage: (content, opts) => waClient.sendMessage(found.id, content, opts)
      };
    }
  }

  // 3. Fallback definitivo para o grupo oficial fixo GARIMPO DE OFERTAS ML
  const fallbackId = '120363410039530708@g.us';
  return {
    id: { _serialized: fallbackId },
    name: 'GARIMPO DE OFERTAS ML',
    sendMessage: (content, opts) => waClient.sendMessage(fallbackId, content, opts)
  };
}

// ==========================================================
// ==========================================================
// CICLO INTELIGENTE DE 8 OFERTAS (5 : 2 : 1)
// FASE 1: 5 ofertas (< R$ 150) - Giro Rápido & Alto Engajamento
// FASE 2: 2 ofertas (R$ 150 a R$ 450) - Ticket Médio
// FASE 3: 1 oferta (R$ 1.000+) - SUPER DESTAQUE (TV, Geladeira, iPhone, Ar, Fogão)
// ==========================================================
const CYCLE_FILE = path.join(__dirname, 'autopost-cycle.json');

const ROTATING_CATEGORIES = [
  { id: 'eletronicos', name: '🎧 Tecnologia & Eletrônicos', categories: ['MLB1000', 'MLB1051', 'MLB1648'] },
  { id: 'eletrodomesticos', name: '🍳 Eletrodomésticos & Cozinha', categories: ['MLB5726', 'MLB1574'] },
  { id: 'casa', name: '🏠 Casa, Organização & Utilidades', categories: ['MLB1574'] },
  { id: 'ferramentas', name: '🔧 Ferramentas & Praticidade', categories: ['MLB263532'] },
  { id: 'esportes', name: '⚽ Esportes & Fitness', categories: ['MLB1276'] },
  { id: 'automotivo', name: '🚗 Acessórios Automotivos', categories: ['MLB1743'] },
  { id: 'beleza', name: '💄 Beleza & Cuidado Pessoal', categories: ['MLB1246'] },
  { id: 'moda', name: '👕 Moda & Vestuário', categories: ['MLB1430'] },
  { id: 'games', name: '🎮 Games & Informática', categories: ['MLB1144', 'MLB1648'] },
  { id: 'pet', name: '🐾 Pet Shop & Animais', categories: ['MLB1071'] },
  { id: 'bebes', name: '👶 Bebês & Crianças', categories: ['MLB1384'] },
  { id: 'geral', name: '⚡ Super Ofertas & Mais Vendidos', categories: [] }
];

// Nichos de Alto Valor e Grande Desejo para a Fase 3
const HIGH_TICKET_NICHES = [
  {
    id: 'smart_tv',
    name: '📺 Smart TVs 4K',
    minPrice: 900,
    sources: [
      'https://www.mercadolivre.com.br/ofertas?category=MLB1000&price=1100-*&sort_by=discount',
      'https://www.mercadolivre.com.br/ofertas?category=MLB1000&price=950-*',
      'https://www.mercadolivre.com.br/ofertas?q=smart+tv&price=1000-*'
    ]
  },
  {
    id: 'ar_condicionado',
    name: '❄️ Ar-Condicionado Split Inverter',
    minPrice: 1100,
    sources: [
      'https://www.mercadolivre.com.br/ofertas?category=MLB5726&price=1200-*&sort_by=discount',
      'https://www.mercadolivre.com.br/ofertas?category=MLB5726&price=1100-*',
      'https://www.mercadolivre.com.br/ofertas?q=ar+condicionado+split+inverter&price=1200-*'
    ]
  },
  {
    id: 'geladeira',
    name: '❄️ Geladeiras Frost Free',
    minPrice: 1500,
    sources: [
      'https://www.mercadolivre.com.br/ofertas?category=MLB5726&price=1600-*&sort_by=discount',
      'https://www.mercadolivre.com.br/ofertas?category=MLB5726&price=1500-*',
      'https://www.mercadolivre.com.br/ofertas?q=geladeira+frost+free&price=1600-*'
    ]
  },
  {
    id: 'iphone_smartphones',
    name: '📱 iPhones & Celulares Premium',
    minPrice: 1400,
    sources: [
      'https://www.mercadolivre.com.br/ofertas?category=MLB1051&price=1600-*&sort_by=discount',
      'https://www.mercadolivre.com.br/ofertas?category=MLB1051&price=1400-*',
      'https://www.mercadolivre.com.br/ofertas?q=iphone&price=1800-*'
    ]
  },
  {
    id: 'fogao_cooktop',
    name: '🔥 Fogões & Cooktops',
    minPrice: 750,
    sources: [
      'https://www.mercadolivre.com.br/ofertas?category=MLB5726&price=800-*&sort_by=discount',
      'https://www.mercadolivre.com.br/ofertas?category=MLB5726&price=750-*',
      'https://www.mercadolivre.com.br/ofertas?q=fogao+cooktop&price=800-*'
    ]
  },
  {
    id: 'lavadora_lavaeseca',
    name: '🧺 Lava e Seca & Lavadoras',
    minPrice: 1400,
    sources: [
      'https://www.mercadolivre.com.br/ofertas?category=MLB5726&price=1500-*&sort_by=discount',
      'https://www.mercadolivre.com.br/ofertas?category=MLB5726&price=1400-*',
      'https://www.mercadolivre.com.br/ofertas?q=lava+e+seca&price=1500-*'
    ]
  }
];

function loadCycleState() {
  const defaults = {
    enabled: true,
    currentStage: 1, // 1: < 150 (5 ofertas), 2: 150-450 (2 ofertas), 3: Alto Ticket (1 oferta)
    countInStage: 0,
    totalSentInCycle: 0,
    totalCyclesCompleted: 0,
    categoryIndex: 0,
    highTicketIndex: 0
  };
  try {
    if (fs.existsSync(CYCLE_FILE)) {
      const data = JSON.parse(fs.readFileSync(CYCLE_FILE, 'utf8'));
      return { ...defaults, ...data };
    }
  } catch (e) {}
  return defaults;
}

function saveCycleState(state) {
  try {
    fs.writeFileSync(CYCLE_FILE, JSON.stringify(state, null, 2), 'utf8');
  } catch (e) {}
}

let cycleState = loadCycleState();

function getCurrentStageInfo() {
  const catIdx = cycleState.categoryIndex || 0;
  const currentCategory = ROTATING_CATEGORIES[catIdx] || ROTATING_CATEGORIES[0];
  const htIdx = cycleState.highTicketIndex || 0;
  const currentHighTicket = HIGH_TICKET_NICHES[htIdx] || HIGH_TICKET_NICHES[0];

  if (cycleState.currentStage === 1) {
    return {
      stage: 1,
      name: 'Até R$ 150 (Giro Rápido)',
      badge: `Fase 1: 5 ofertas < R$ 150 [${currentCategory.name}]`,
      targetCount: 5,
      currentCount: cycleState.countInStage,
      progress: cycleState.countInStage,
      maxPrice: 150,
      minPrice: 5,
      currentCategory: currentCategory.name,
      nextHighTicket: currentHighTicket.name
    };
  } else if (cycleState.currentStage === 2) {
    return {
      stage: 2,
      name: 'Ticket Médio (R$ 150 a R$ 450)',
      badge: `Fase 2: 2 ofertas Médio Valor (R$ 150 a R$ 450) [${currentCategory.name}]`,
      targetCount: 2,
      currentCount: cycleState.countInStage,
      progress: cycleState.countInStage,
      maxPrice: 450,
      minPrice: 150,
      currentCategory: currentCategory.name,
      nextHighTicket: currentHighTicket.name
    };
  } else {
    return {
      stage: 3,
      name: `Super Destaque (${currentHighTicket.name})`,
      badge: `Fase 3: 1 Super Destaque [${currentHighTicket.name}]`,
      targetCount: 1,
      currentCount: cycleState.countInStage,
      progress: cycleState.countInStage,
      maxPrice: null,
      minPrice: currentHighTicket.minPrice || 900,
      currentCategory: currentHighTicket.name,
      nextHighTicket: currentHighTicket.name
    };
  }
}

function advanceCycle() {
  cycleState.countInStage++;
  cycleState.totalSentInCycle++;
  // Alterna automaticamente a categoria a cada envio para diversificar os produtos no grupo
  cycleState.categoryIndex = ((cycleState.categoryIndex || 0) + 1) % ROTATING_CATEGORIES.length;

  if (cycleState.currentStage === 1 && cycleState.countInStage >= 5) {
    cycleState.currentStage = 2;
    cycleState.countInStage = 0;
    console.log('🔄 [Ciclo 8 Rodadas] Concluídas 5 ofertas < R$ 150! Avançando para a Fase 2 (2 ofertas de R$ 150 a R$ 450).');
  } else if (cycleState.currentStage === 2 && cycleState.countInStage >= 2) {
    cycleState.currentStage = 3;
    cycleState.countInStage = 0;
    const htIdx = cycleState.highTicketIndex || 0;
    const currentHighTicket = HIGH_TICKET_NICHES[htIdx] || HIGH_TICKET_NICHES[0];
    console.log(`💎 [Ciclo 8 Rodadas] Concluídas 2 ofertas médias! Avançando para a Fase 3 (1 Super Destaque de Alto Valor: ${currentHighTicket.name}).`);
  } else if (cycleState.currentStage >= 3 && cycleState.countInStage >= 1) {
    cycleState.currentStage = 1;
    cycleState.countInStage = 0;
    cycleState.totalSentInCycle = 0;
    cycleState.highTicketIndex = ((cycleState.highTicketIndex || 0) + 1) % HIGH_TICKET_NICHES.length;
    cycleState.totalCyclesCompleted = (cycleState.totalCyclesCompleted || 0) + 1;
    console.log(`🎉 [Ciclo 8 Rodadas] Ciclo #${cycleState.totalCyclesCompleted} finalizado com sucesso (5 giro rápido + 2 médio + 1 alto ticket)! Reiniciando na Fase 1.`);
  }

  saveCycleState(cycleState);
}

// Busca ofertas navegando por múltiplas páginas de ofertas e categorias respeitando o ciclo de preço e rotação de nicho
async function getNextUnpostedDeal(stageInfo = null, minDiscount = 20) {
  const activeStage = stageInfo || getCurrentStageInfo();
  const isStage3 = activeStage && activeStage.stage === 3;
  const isStage2 = activeStage && activeStage.stage === 2;
  const isStage1 = activeStage && activeStage.stage === 1;

  let sources = [];

  if (isStage3) {
    // FASE 3: SUPER DESTAQUE DE ALTO VALOR (TV, Geladeira, iPhone, Ar Condicionado, Fogão, Lava e Seca)
    const htIdx = cycleState.highTicketIndex || 0;
    const currentHighTicket = HIGH_TICKET_NICHES[htIdx] || HIGH_TICKET_NICHES[0];
    console.log(`💎 [Fase 3 - Alto Ticket] Priorizando Super Destaque: ${currentHighTicket.name}`);

    // Prioriza as fontes do nicho específico da rodada
    sources.push(...currentHighTicket.sources);

    // Adiciona como fallback os outros nichos de alto ticket
    for (let i = 0; i < HIGH_TICKET_NICHES.length; i++) {
      if (i === htIdx) continue;
      sources.push(...HIGH_TICKET_NICHES[i].sources);
    }
    // Fallback geral de alto valor
    sources.push('https://www.mercadolivre.com.br/ofertas?category=MLB5726&price=1000-*&sort_by=discount');
    sources.push('https://www.mercadolivre.com.br/ofertas?category=MLB1000&price=1000-*&sort_by=discount');
    sources.push('https://www.mercadolivre.com.br/ofertas?category=MLB1051&price=1200-*&sort_by=discount');
  } else {
    // FASE 1 (< R$ 150) ou FASE 2 (R$ 150 a R$ 450)
    const catIdx = cycleState.categoryIndex || 0;
    const currentCategory = ROTATING_CATEGORIES[catIdx] || ROTATING_CATEGORIES[0];
    const priceParam = isStage1 ? 'price=*-150' : 'price=150-450';

    console.log(`🎯 [Rotação de Nicho] Priorizando categoria: ${currentCategory.name} (${isStage1 ? 'Até R$ 150' : 'R$ 150 a R$ 450'})`);

    const prioritySources = [];
    if (currentCategory.categories && currentCategory.categories.length > 0) {
      for (const catCode of currentCategory.categories) {
        prioritySources.push(`https://www.mercadolivre.com.br/ofertas?category=${catCode}&${priceParam}&sort_by=discount&page=1`);
        prioritySources.push(`https://www.mercadolivre.com.br/ofertas?category=${catCode}&${priceParam}&page=1`);
        prioritySources.push(`https://www.mercadolivre.com.br/mais-vendidos/${catCode}`);
        const hub = resolveSafeMLUrl(catCode);
        if (hub && !prioritySources.includes(hub)) prioritySources.push(hub);
      }
    } else {
      prioritySources.push(`https://www.mercadolivre.com.br/ofertas?${priceParam}&sort_by=discount&page=1`);
      prioritySources.push(`https://www.mercadolivre.com.br/ofertas?${priceParam}&page=1`);
      prioritySources.push('https://www.mercadolivre.com.br/mais-vendidos');
    }

    const fallbackSources = [];
    for (let i = 0; i < ROTATING_CATEGORIES.length; i++) {
      if (i === catIdx) continue;
      const cat = ROTATING_CATEGORIES[i];
      if (cat.categories && cat.categories.length > 0) {
        for (const catCode of cat.categories) {
          fallbackSources.push(`https://www.mercadolivre.com.br/ofertas?category=${catCode}&${priceParam}&sort_by=discount&page=1`);
          fallbackSources.push(`https://www.mercadolivre.com.br/mais-vendidos/${catCode}`);
        }
      }
    }
    fallbackSources.push(`https://www.mercadolivre.com.br/ofertas?${priceParam}&sort_by=discount&page=1`);
    fallbackSources.push('https://www.mercadolivre.com.br/mais-vendidos');

    sources = [...prioritySources, ...fallbackSources];
  }

  const matchesStagePrice = (d) => {
    const p = typeof d === 'number' ? d : d?.price;
    if (!p || isNaN(p) || p < 5) return false;
    if (activeStage && activeStage.minPrice && p < activeStage.minPrice) return false;
    if (activeStage && activeStage.maxPrice !== null && activeStage.maxPrice !== undefined) {
      if (p > activeStage.maxPrice) return false;
    }
    return true;
  };

  // Regra de desconto inteligente proporcional ao ticket
  // Alto Ticket (R$ 1.000+): 8% já é uma grande pechincha em reais (R$ 100+ de desconto)
  // Ticket Médio (R$ 150 a R$ 450): 15%
  // Giro Rápido (< R$ 150): minDiscount (padrão 20% a 25%)
  const effectiveMinDiscount = isStage3 ? 8 : (isStage2 ? 15 : minDiscount);

  // 1. Primeira passada: busca produtos inéditos com o desconto mínimo adequado e preço da fase
  for (const src of sources) {
    try {
      const isDeals = src.includes('/ofertas');
      const deals = isDeals ? await scrapeDealsPage(src) : await scrapeBestSellers(src);
      for (const d of deals) {
        if (!d || !hasValidImageUrl(d.img)) continue;
        if (!matchesStagePrice(d.price)) continue;
        if (isProductAlreadyPosted(d)) continue;
        const monotony = isProductMonotonous(d);
        if (monotony.monotonous) continue;
        // Prioriza estritamente produtos com desconto real comprovado no Mercado Livre (De: e Por:)
        if (!d.oldPrice || d.oldPrice <= d.price) continue;
        const discountNum = parseInt((d.discount || '').replace(/\D/g, '')) || 0;
        if (isStage3 && (discountNum >= effectiveMinDiscount || (d.coupon && d.coupon.trim()) || d.isFreeShipping)) {
          return d;
        }
        if (discountNum >= effectiveMinDiscount) {
          return d;
        }
      }
    } catch (e) {}
  }

  // 2. Fallback de resgate suave: busca com desconto menor respeitando a faixa de preço
  for (const src of sources.slice(0, 8)) {
    try {
      const deals = await scrapeDealsPage(src);
      for (const d of deals) {
        if (!d || !hasValidImageUrl(d.img)) continue;
        if (!matchesStagePrice(d.price)) continue;
        if (isProductAlreadyPosted(d)) continue;
        const monotony = isProductMonotonous(d);
        if (monotony.monotonous) continue;
        if (!d.oldPrice || d.oldPrice <= d.price) continue;
        const discountNum = parseInt((d.discount || '').replace(/\D/g, '')) || 0;
        if (isStage3 || discountNum >= 10) {
          return d;
        }
      }
    } catch (e) {}
  }

  // 3. Fallback amplo: se esgotou nas específicas, busca ofertas gerais respeitando o preço
  try {
    const generalUrl = isStage3 
      ? 'https://www.mercadolivre.com.br/ofertas?category=MLB5726&price=1000-*' 
      : (isStage1 ? 'https://www.mercadolivre.com.br/ofertas?price=*-150' : 'https://www.mercadolivre.com.br/ofertas?price=150-450');
    const generalDeals = await scrapeDealsPage(generalUrl);
    for (const d of generalDeals) {
      if (!d || !hasValidImageUrl(d.img)) continue;
      if (!matchesStagePrice(d.price)) continue;
      if (isProductAlreadyPosted(d)) continue;
      const monotony = isProductMonotonous(d);
      if (monotony.monotonous) continue;
      if (!d.oldPrice || d.oldPrice <= d.price) continue;
      return d;
    }
  } catch (e) {}

  // 4. Fallback de Desbloqueio Garantido: se a faixa de preço atual esgotou temporariamente,
  // busca qualquer oferta inédita sem travar o robô
  try {
    console.log(`⚡ [Auto-Post] Faixa de preço de ${activeStage?.name || 'ofertas'} temporariamente esgotada. Buscando melhor oferta geral inédita para manter o fluxo ativo...`);
    const rescueDeals = await scrapeDealsPage('https://www.mercadolivre.com.br/ofertas');
    for (const d of rescueDeals) {
      if (!d || !hasValidImageUrl(d.img)) continue;
      if (isProductAlreadyPosted(d)) continue;
      const monotony = isProductMonotonous(d);
      if (monotony.monotonous) continue;
      if (!d.oldPrice || d.oldPrice <= d.price) continue;
      return d;
    }
  } catch (e) {}

  // 5. Fallback por Termos Populares de Alta Conversão com Rotação Dinâmica (evita cair sempre no mesmo nicho)
  const SEARCH_FALLBACKS = [
    'https://www.mercadolivre.com.br/c/eletronicos-audio-e-video',
    'https://www.mercadolivre.com.br/c/casa-moveis-e-decoracao',
    'https://www.mercadolivre.com.br/c/acessorios-para-veiculos',
    'https://www.mercadolivre.com.br/c/esportes-e-fitness',
    'https://www.mercadolivre.com.br/c/eletrodomesticos',
    'https://www.mercadolivre.com.br/c/ferramentas',
    'https://www.mercadolivre.com.br/mais-vendidos'
  ];
  // Embaralha para que cada fallback teste categorias variadas
  const shuffledFallbacks = [...SEARCH_FALLBACKS].sort(() => Math.random() - 0.5);
  for (const searchUrl of shuffledFallbacks) {
    try {
      const searchDeals = await scrapeDealsPage(searchUrl);
      for (const d of searchDeals) {
        if (!d || !hasValidImageUrl(d.img)) continue;
        if (!matchesStagePrice(d.price)) continue;
        if (isProductAlreadyPosted(d)) continue;
        const monotony = isProductMonotonous(d);
        if (monotony.monotonous) continue;
        if (!d.oldPrice || d.oldPrice <= d.price) continue;
        return d;
      }
    } catch (e) {}
  }

  // 6. Super Fallback Resiliente: Coleta ofertas ao vivo oficiais do Mercado Livre respeitando estritamente a janela de 72h e Anti-Monotonia
  console.log(`⚡ [Auto-Post] Buscando garantia de oferta ao vivo para ${activeStage?.name || 'etapa atual'}...`);
  try {
    const stageDeals = await scrapeMercadoLivreFeedFallback(sources[0] || '', activeStage?.name || '');
    for (const d of stageDeals) {
      if (!d || !hasValidImageUrl(d.img)) continue;
      if (!matchesStagePrice(d.price)) continue;
      if (!d.oldPrice || d.oldPrice <= d.price) continue;
      if (!isProductAlreadyPosted(d, 72)) {
        const monotony = isProductMonotonous(d);
        if (monotony.monotonous) continue;
        return d;
      }
    }
    
    // Se a categoria específica estiver temporariamente esgotada em 72h,
    // busca no feed geral de Mais Vendidos mantendo a proteção anti-repetição de 72h e anti-monotonia
    console.log(`🛡️ [Auto-Post] Categoria esgotada nas últimas 72h. Buscando nos Mais Vendidos gerais inéditos e variados...`);
    const geralDeals = await scrapeBestSellers('https://www.mercadolivre.com.br/mais-vendidos');
    for (const d of geralDeals) {
      if (!d || !hasValidImageUrl(d.img)) continue;
      if (!matchesStagePrice(d.price)) continue;
      if (!d.oldPrice || d.oldPrice <= d.price) continue;
      if (!isProductAlreadyPosted(d, 72)) {
        const monotony = isProductMonotonous(d);
        if (monotony.monotonous) continue;
        return d;
      }
    }

    // Como última opção de segurança, busca qualquer oferta geral inédita de 72h e não monótona
    for (const d of geralDeals) {
      if (!d || !hasValidImageUrl(d.img)) continue;
      if (!d.oldPrice || d.oldPrice <= d.price) continue;
      if (!isProductAlreadyPosted(d, 72)) {
        const monotony = isProductMonotonous(d);
        if (monotony.monotonous) continue;
        return d;
      }
    }
  } catch (err) {
    console.warn('[Auto-Post] Aviso no fallback resiliente:', err.message);
  }

  return null;
}

// Disparar uma oferta automática
async function dispatchNextDeal() {
  if (!isAutoPosting || waStatus !== 'ready') return;

  // 1. Checagem do Horário de Funcionamento (ex: repouso entre 21:30 e 07:30)
  const hoursCheck = checkOperatingHours();
  if (!hoursCheck.isAllowed) {
    const startStr = autoPostConfig.operatingHours?.start || '07:30';
    const endStr = autoPostConfig.operatingHours?.end || '21:30';
    console.log(`🌙 [Horário Noturno] Bot em repouso programado (${endStr} às ${startStr}).`);
    console.log(`⏰ Próximo disparo automático programado para ${hoursCheck.formattedWake} (daqui a ~${Math.round(hoursCheck.waitMinutes / 60)}h ${hoursCheck.waitMinutes % 60}m).`);

    // Registra log para visualização no painel
    const sleepTitle = `🌙 Repouso Noturno Ativo (${endStr} às ${startStr})`;
    if (!postLogs.length || postLogs[0].title !== sleepTitle) {
      postLogs.unshift({
        id: Date.now(),
        title: sleepTitle,
        price: '-',
        discount: '-',
        time: new Date().toLocaleTimeString('pt-BR'),
        status: `Dormindo até as ${hoursCheck.formattedWake} 💤`
      });
      if (postLogs.length > 50) postLogs.pop();
    }

    nextPostTimestamp = hoursCheck.wakeDate.getTime();
    if (nextPostTimeout) clearTimeout(nextPostTimeout);
    nextPostTimeout = setTimeout(() => {
      console.log('☀️ [Bom dia!] Horário comercial iniciado. Retomando postagens no grupo!');
      dispatchNextDeal();
    }, hoursCheck.waitMs);
    return;
  }

  try {
    const targetChat = await resolveTargetChat(autoPostConfig.targetGroupId, autoPostConfig.targetGroupName);
    if (!targetChat) {
      console.warn(`⚠️ Grupo de destino "${autoPostConfig.targetGroupName}" não encontrado. Tentando novamente em 2 minutos.`);
      scheduleNextRun(2);
      return;
    }

    // Busca o próximo produto respeitando o ciclo estratégico (10 < R$150 -> 5 < R$300 -> 2 Sem Limite)
    const stageInfo = getCurrentStageInfo();
    let candidate = null;
    let media = null;

    // Filtro de Foto: busca produtos e se não conseguir carregar a foto, descarta e pula para o próximo!
    const MAX_PHOTO_ATTEMPTS = 25;
    for (let attempt = 0; attempt < MAX_PHOTO_ATTEMPTS; attempt++) {
      const cand = await getNextUnpostedDeal(stageInfo, autoPostConfig.minDiscount);
      if (!cand) break;

      console.log(`🔍 [Filtro de Foto ${attempt + 1}/${MAX_PHOTO_ATTEMPTS}] Validando imagem para "${cand.title}" (${cand.priceFormatted})...`);
      const candMedia = await getProductMedia(cand.img, cand.link);
      if (candMedia) {
        candidate = cand;
        media = candMedia;
        console.log(`📸 Foto confirmada e validada com sucesso: "${cand.title}"!`);
        break;
      } else {
        console.warn(`⚠️ [Filtro de Foto] Foto não pôde ser carregada para "${cand.title}". Descartando e pulando para o próximo...`);
        recordProductPosted(cand); // descarta no histórico anti-repetição para pular para o próximo
        postLogs.unshift({
          id: Date.now(),
          title: cand.title,
          price: cand.priceFormatted,
          discount: cand.discount,
          time: new Date().toLocaleTimeString('pt-BR'),
          status: '⚠️ Sem foto válida - Pulando p/ próximo ⏩'
        });
        if (postLogs.length > 50) postLogs.pop();
      }
    }

    if (candidate && media) {
      const message = await formatAffiliateMessage(candidate, autoPostConfig.copyStyle, autoPostConfig.affiliateTag);
      const targetId = targetChat.id._serialized || targetChat.id;
      
      let result;
      try {
        result = await sendProductOffer(targetId, message, media);
      } catch (sendErr) {
        const errMsg = sendErr?.message || '';
        const isBrowserCrash = errMsg.includes('detached Frame') ||
          errMsg.includes('Target closed') ||
          errMsg.includes('Session closed') ||
          errMsg.includes('Execution context was destroyed') ||
          errMsg.includes('Protocol error') ||
          errMsg.includes('Crash');

        if (!isBrowserCrash) {
          console.warn(`⚠️ [WhatsApp Envio] Falha ao enviar para "${candidate.title}": ${errMsg}. Descartando produto problemático para manter o fluxo ativo...`);
          recordProductPosted(candidate);
        } else {
          console.warn(`🚨 [WhatsApp] Falha de conexão/navegador detectada (${errMsg}). Preservando "${candidate.title}" para reenvio após reconexão.`);
        }

        postLogs.unshift({
          id: Date.now(),
          title: candidate.title,
          price: candidate.priceFormatted,
          discount: candidate.discount,
          time: new Date().toLocaleTimeString('pt-BR'),
          status: isBrowserCrash ? `🔄 Reconectando WhatsApp (${errMsg.slice(0, 60)})` : `⚠️ Falha foto (${errMsg.slice(0, 60)})`
        });
        if (postLogs.length > 50) postLogs.pop();

        consecutiveSendFailures = (consecutiveSendFailures || 0) + 1;
        if (consecutiveSendFailures >= 2 || isBrowserCrash) {
          console.warn(`⚠️ [Watchdog 24/7] Restaurando cliente WhatsApp com nova instância do navegador...`);
          consecutiveSendFailures = 0;
          waStatus = 'disconnected';
          initWhatsAppClient(false, null, true);
          scheduleNextRun(1); // 1 minuto para carregar o WhatsApp Web
        } else {
          console.log('⏩ [Auto-Post] Buscando imediatamente a próxima oferta inédita...');
          scheduleNextRun(0.2); // ~12 segundos
        }
        return;
      }

      consecutiveSendFailures = 0;

      // Registra no histórico persistido em disco para NUNCA mais repetir
      recordProductPosted(candidate);

      const stageDesc = `[Fase ${stageInfo.stage}: ${stageInfo.currentCount + 1}/${stageInfo.targetCount} (${stageInfo.name}) - ${stageInfo.currentCategory || 'Variado'}]`;

      // Avança a contagem do ciclo
      advanceCycle();

      const successStatus = result.hasImage 
        ? `Foto + Oferta Enviada! 📸✅ ${stageDesc}`
        : `Oferta Enviada (Card Oficial)! ⚡✅ ${stageDesc}`;

      postLogs.unshift({
        id: Date.now(),
        title: candidate.title,
        price: candidate.priceFormatted,
        discount: candidate.discount,
        time: new Date().toLocaleTimeString('pt-BR'),
        status: successStatus
      });
      if (postLogs.length > 50) postLogs.pop();

      console.log(`🚀 [Auto-Post] ${stageDesc} Oferta enviada para "${targetChat.name}": ${candidate.title} (${candidate.priceFormatted}) [Foto: ${result.hasImage ? 'Sim' : 'Card'}]`);
      scheduleNextRun();
    } else {
      const stageInfo = getCurrentStageInfo();
      console.log(`ℹ️ [Auto-Post] Nenhuma oferta inédita com foto no filtro atual (${stageInfo.badge}). Repetindo varredura em 2 minutos...`);
      postLogs.unshift({
        id: Date.now(),
        title: `Buscando novas ofertas com foto no Mercado Livre (${stageInfo.name})...`,
        price: '-',
        discount: '-',
        time: new Date().toLocaleTimeString('pt-BR'),
        status: 'Buscando novos produtos 🔄'
      });
      if (postLogs.length > 50) postLogs.pop();
      scheduleNextRun(2);
    }
  } catch (err) {
    console.error('Erro ao disparar oferta automática:', err.message);
    scheduleNextRun(3);
  }
}

function scheduleNextRun(customMinutes = null) {
  if (!isAutoPosting) return;

  // Checa se o próximo ciclo cairia no horário noturno
  const hoursCheck = checkOperatingHours();
  if (!hoursCheck.isAllowed) {
    console.log(`🌙 [Auto-Post] Entrando em repouso noturno até as ${hoursCheck.formattedWake}.`);
    nextPostTimestamp = hoursCheck.wakeDate.getTime();
    if (nextPostTimeout) clearTimeout(nextPostTimeout);
    nextPostTimeout = setTimeout(() => {
      console.log('☀️ [Bom dia!] Horário comercial iniciado. Retomando postagens no grupo!');
      dispatchNextDeal();
    }, hoursCheck.waitMs);
    return;
  }

  const delays = (autoPostConfig.delays && autoPostConfig.delays.length > 0)
    ? autoPostConfig.delays
    : [3, 5, 7, 9, 12, 15, 25];

  const baseMinutes = (customMinutes !== null && customMinutes > 0)
    ? customMinutes
    : delays[Math.floor(Math.random() * delays.length)];

  // Adiciona variação aleatória de segundos (jitter humano) para quebrar padrão robótico
  const jitterSeconds = (autoPostConfig.antiBot?.jitterSeconds !== false)
    ? Math.floor(Math.random() * 42) + 12
    : 0;

  const delayMs = (baseMinutes * 60 + jitterSeconds) * 1000;

  nextPostTimestamp = Date.now() + delayMs;
  const totalSec = Math.round(delayMs / 1000);
  console.log(`⏱️ [Auto-Post] Próximo envio agendado para daqui a ${Math.floor(totalSec / 60)}m ${totalSec % 60}s.`);

  if (nextPostTimeout) clearTimeout(nextPostTimeout);
  nextPostTimeout = setTimeout(() => {
    dispatchNextDeal();
  }, delayMs);
}

function stopAutoPoster() {
  isAutoPosting = false;
  if (nextPostTimeout) {
    clearTimeout(nextPostTimeout);
    nextPostTimeout = null;
  }
  nextPostTimestamp = null;
  console.log('⏸️ [Auto-Post] Automação pausada.');
}

// ==========================================================
// ROTAS DA API
// ==========================================================

app.get('/api/categories', (req, res) => {
  res.json({ categories: CATEGORIES });
});

app.get('/api/mine', async (req, res) => {
  const categoryId = req.query.category || 'ofertas';
  const isForce = req.query.force === 'true';
  const categoryObj = CATEGORIES.find(c => c.id === categoryId) || CATEGORIES[0];

  if (isForce) {
    cache.delete(categoryObj.url);
  }

  try {
    let products = [];
    if (categoryObj.isDeals) {
      products = await scrapeDealsPage(categoryObj.url);
    } else {
      products = await scrapeBestSellers(categoryObj.url);
    }

    res.json({
      success: true,
      category: categoryObj,
      total: products.length,
      products,
    });
  } catch (err) {
    console.error(`Erro ao minerar ${categoryId}:`, err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/whatsapp/connect', async (req, res) => {
  const { phoneNumber, forceClean } = req.body || {};
  const cleanPhone = phoneNumber ? sanitizePhoneNumber(phoneNumber) : null;

  // Se o navegador já está com QR Code ativo e o usuário solicitou pareamento por telefone,
  // gera o código diretamente sem precisar reiniciar o processo do Chrome
  if (cleanPhone && waClient && waStatus === 'qr_ready') {
    try {
      console.log(`📱 [WhatsApp] Solicitando código de pareamento dinâmico para: +${cleanPhone}...`);
      const code = await waClient.requestPairingCode(cleanPhone, true);
      if (code) {
        pairingCode = code;
        waStatus = 'code_ready';
        lastWaError = null;
        return res.json({ success: true, status: waStatus, pairingCode: code, qrCode: qrCodeDataUrl });
      }
    } catch (pairErr) {
      console.warn('⚠️ [WhatsApp] Pareamento dinâmico limitado pela Meta:', pairErr?.name || pairErr?.message || pairErr);
      lastWaError = 'O WhatsApp limitou solicitações por SMS/número no momento. Conecte apontando a câmera do WhatsApp para o QR Code abaixo!';
      return res.json({ success: false, status: waStatus, error: lastWaError, qrCode: qrCodeDataUrl });
    }
  }

  initWhatsAppClient(!!forceClean, phoneNumber);
  res.json({ success: true, status: waStatus, phoneNumber: phoneNumber || null });
});


app.post('/api/whatsapp/reset', (req, res) => {
  const { phoneNumber } = req.body || {};
  console.log(`🔄 [Reset] Solicitado reset de sessão... ${phoneNumber ? `(Número: ${phoneNumber})` : '(QR Code)'}`);
  pairingCode = null;
  qrCodeDataUrl = null;
  lastWaError = null;
  initWhatsAppClient(true, phoneNumber || null);
  res.json({ success: true, message: 'Reiniciando autenticação...' });
});

app.get('/api/whatsapp/status', (req, res) => {
  const hoursCheck = checkOperatingHours();
  const stageInfo = getCurrentStageInfo();
  const historyCount = postedRecords.length || Math.floor((postedIdsSet.size + postedTitlesSet.size) / 2) || postedIdsSet.size;
  res.json({
    status: waStatus,
    qrCode: qrCodeDataUrl,
    pairingCode: pairingCode,
    lastError: lastWaError,
    isAutoPosting,
    autoPostConfig,
    cycle: {
      ...cycleState,
      stageInfo
    },
    historyCount,
    nextPostTimestamp,
    isNightSleep: !hoursCheck.isAllowed,
    nextWakeFormatted: hoursCheck.formattedWake || '07:30',
    logs: postLogs.slice(0, 15),
  });
});


app.get('/api/whatsapp/history', (req, res) => {
  const total = postedRecords.length || Math.floor((postedIdsSet.size + postedTitlesSet.size) / 2) || postedIdsSet.size;
  res.json({
    success: true,
    historyCount: total,
    recent: postedRecords.slice(-30).reverse()
  });
});

app.post('/api/whatsapp/history/clear', (req, res) => {
  postedIdsSet.clear();
  postedSlugsSet.clear();
  postedTitlesSet.clear();
  postedRecords = [];
  saveHistory();
  console.log('🧹 [Anti-Repetição] Histórico anti-repetição limpo a pedido do usuário.');
  res.json({ success: true, message: 'Memória anti-repetição reiniciada com sucesso!', historyCount: 0 });
});

app.post('/api/whatsapp/cycle/reset', (req, res) => {
  cycleState = {
    enabled: true,
    currentStage: 1,
    countInStage: 0,
    totalSentInCycle: 0,
    totalCyclesCompleted: cycleState.totalCyclesCompleted || 0,
    categoryIndex: 0,
    highTicketIndex: 0
  };
  saveCycleState(cycleState);
  res.json({ success: true, cycle: { ...cycleState, stageInfo: getCurrentStageInfo() } });
});

app.get('/api/whatsapp/groups', async (req, res) => {
  if (waStatus !== 'ready' || !waClient) {
    return res.json({
      success: true,
      groups: cachedGroups,
      message: 'WhatsApp ainda conectando e sincronizando conversas...'
    });
  }

  // Se já temos grupos em cache e não foi pedido reload forçado, responde instantaneamente
  if (cachedGroups.length > 0 && req.query.force !== 'true') {
    return res.json({
      success: true,
      groups: cachedGroups,
      total: cachedGroups.length
    });
  }

  try {
    const groups = await safeGetGroups();
    res.json({
      success: true,
      groups: (groups && groups.length > 0) ? groups : cachedGroups,
      total: (groups && groups.length > 0) ? groups.length : cachedGroups.length
    });
  } catch (err) {
    console.warn('Aviso: Erro ao obter grupos:', err.message);
    res.json({
      success: true,
      groups: cachedGroups,
      warning: err.message
    });
  }
});

// Informações do grupo (membros reais, capacidade e dados do Novo Grupo VIP)
app.get('/api/whatsapp/group-info', async (req, res) => {
  const targetId = autoPostConfig.targetGroupId;
  let membersCount = 35; // Contagem padrão inicial
  const maxMembers = 500;

  if (waStatus === 'ready' && waClient && targetId) {
    try {
      if (waClient.pupPage) {
        const liveCount = await withTimeout(waClient.pupPage.evaluate((gId) => {
          try {
            const collections = window.require('WAWebCollections');
            const chat = collections?.Chat?.get(gId);
            if (chat && chat.groupMetadata && chat.groupMetadata.participants) {
              const count = chat.groupMetadata.participants.length || chat.groupMetadata.participants.models?.length;
              if (typeof count === 'number' && count > 0) return count;
            }
          } catch (e) {}
          return null;
        }, targetId), 4000, 'Timeout ao ler contagem de membros');

        if (typeof liveCount === 'number' && liveCount > 0) {
          membersCount = liveCount;
        }
      }
    } catch (e) {
      // Ignora erro e mantém fallback seguro
    }
  }

  res.json({
    success: true,
    groupId: targetId || null,
    groupName: autoPostConfig.targetGroupName || 'GARIMPO DE OFERTAS ML',
    membersCount: membersCount,
    maxMembers: maxMembers
  });
});

// Busca ou valida grupo pelo nome, ID ou link de convite
app.post('/api/whatsapp/find-group', async (req, res) => {
  const { query } = req.body;
  if (!query || !query.trim()) {
    return res.status(400).json({ success: false, error: 'Digite o nome do grupo ou cole o link de convite.' });
  }

  if (waStatus !== 'ready') {
    return res.status(400).json({ success: false, error: 'Conecte o WhatsApp escaneando o QR Code primeiro!' });
  }

  try {
    const group = await findGroup(query.trim());
    if (group) {
      res.json({ success: true, group });
    } else {
      res.json({
        success: false,
        error: `Grupo "${query}" não foi encontrado. Dica: Se o grupo foi criado recentemente no celular e ainda não tem mensagens, envie um "oi" nele pelo celular para o WhatsApp Web sincronizar, ou cole o Link de Convite do grupo aqui!`
      });
    }
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Envio de teste manual imediato
app.post('/api/whatsapp/send-test', async (req, res) => {
  const { targetGroupId, targetGroupName, affiliateTag, copyStyle } = req.body;

  if (waStatus !== 'ready') {
    return res.status(400).json({ success: false, error: 'Conecte o WhatsApp primeiro!' });
  }

  try {
    const targetChat = await resolveTargetChat(targetGroupId, targetGroupName);
    if (!targetChat) {
      return res.status(404).json({ success: false, error: `Grupo "${targetGroupName || targetGroupId}" não encontrado no seu WhatsApp.` });
    }

    // Busca oferta que ainda não foi postada e com foto comprovada
    const stageInfo = getCurrentStageInfo();
    let sample = null;
    let media = null;

    for (let i = 0; i < 20; i++) {
      const cand = (i === 0) 
        ? await getNextUnpostedDeal(stageInfo, 10) 
        : await getNextUnpostedDeal(null, 10);
      if (!cand) break;

      const candMedia = await getProductMedia(cand.img, cand.link);
      if (candMedia) {
        sample = cand;
        media = candMedia;
        break;
      } else {
        console.warn(`⚠️ [Teste Manual] Foto não pôde ser carregada para "${cand.title}". Pulando para o próximo produto...`);
        recordProductPosted(cand); // descarta e pula para o próximo
      }
    }

    if (!sample || !media) {
      const deals = await scrapeDealsPage('https://www.mercadolivre.com.br/mais-vendidos');
      for (const d of deals) {
        if (!d || !hasValidImageUrl(d.img) || !d.oldPrice || d.oldPrice <= d.price) continue;
        const dMedia = await getProductMedia(d.img, d.link);
        if (dMedia) {
          sample = d;
          media = dMedia;
          break;
        } else {
          recordProductPosted(d);
        }
      }
    }

    if (!sample || !media) {
      return res.status(404).json({ success: false, error: 'Nenhuma oferta com imagem compatível encontrada para teste.' });
    }

    const message = await formatAffiliateMessage(sample, copyStyle || 'urgencia', affiliateTag);
    const targetId = targetChat.id._serialized || targetChat.id;
    let result;
    try {
      result = await sendProductOffer(targetId, message, media);
    } catch (testErr) {
      recordProductPosted(sample);
      return res.status(500).json({ success: false, error: `Falha ao enviar foto do produto "${sample.title}": ${testErr.message}. O produto foi descartado.` });
    }

    // Registra o produto testado no histórico persistido para não repetir no grupo
    recordProductPosted(sample);

    res.json({
      success: true,
      productTitle: sample.title,
      groupName: targetChat.name,
      hasImage: result.hasImage,
      affiliateLink: buildAffiliateLink(sample.link, affiliateTag)
    });
  } catch (err) {
    console.error('Erro ao enviar teste:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/whatsapp/autopost/start', (req, res) => {
  const { targetGroupId, targetGroupName, affiliateTag, delays, copyStyle, minDiscount, operatingHours, antiBot } = req.body;

  if (waStatus !== 'ready') {
    return res.status(400).json({ success: false, error: 'Conecte o WhatsApp primeiro!' });
  }

  if (!targetGroupId && !targetGroupName) {
    return res.status(400).json({ success: false, error: 'Selecione ou digite o nome do grupo!' });
  }

  const effectiveTag = (affiliateTag && affiliateTag.trim()) ? affiliateTag.trim() : (autoPostConfig.affiliateTag || 'givi713407');

  autoPostConfig = {
    targetGroupId: targetGroupId || autoPostConfig.targetGroupId || '',
    targetGroupName: targetGroupName || autoPostConfig.targetGroupName || '',
    affiliateTag: effectiveTag,
    delays: (delays && delays.length) ? delays : [3, 5, 7, 9, 12, 15, 25],
    copyStyle: copyStyle || 'urgencia',
    minDiscount: minDiscount || 20,
    isActive: true, // Salva ativo para retomar automaticamente após reinício
    operatingHours: {
      enabled: operatingHours?.enabled !== undefined ? operatingHours.enabled : (autoPostConfig.operatingHours?.enabled ?? true),
      start: operatingHours?.start || autoPostConfig.operatingHours?.start || '07:30',
      end: operatingHours?.end || autoPostConfig.operatingHours?.end || '21:30',
    },
    antiBot: {
      enabled: antiBot?.enabled !== undefined ? antiBot.enabled : (autoPostConfig.antiBot?.enabled ?? true),
      typingSimulation: antiBot?.typingSimulation !== undefined ? antiBot.typingSimulation : (autoPostConfig.antiBot?.typingSimulation ?? true),
      jitterSeconds: antiBot?.jitterSeconds !== undefined ? antiBot.jitterSeconds : (autoPostConfig.antiBot?.jitterSeconds ?? true),
      spintax: antiBot?.spintax !== undefined ? antiBot.spintax : (autoPostConfig.antiBot?.spintax ?? true),
    }
  };

  saveAutoPostConfig(autoPostConfig);

  isAutoPosting = true;
  dispatchNextDeal();

  res.json({ success: true, config: autoPostConfig });
});

app.post('/api/whatsapp/autopost/config', (req, res) => {
  const { targetGroupId, targetGroupName, operatingHours, antiBot, delays, copyStyle, minDiscount, affiliateTag } = req.body;
  if (targetGroupId) {
    autoPostConfig.targetGroupId = targetGroupId.trim();
  }
  if (targetGroupName) {
    autoPostConfig.targetGroupName = targetGroupName.trim();
  }
  if (operatingHours) {
    autoPostConfig.operatingHours = { ...autoPostConfig.operatingHours, ...operatingHours };
  }
  if (antiBot) {
    autoPostConfig.antiBot = { ...autoPostConfig.antiBot, ...antiBot };
  }
  if (delays && delays.length) autoPostConfig.delays = delays;
  if (copyStyle) autoPostConfig.copyStyle = copyStyle;
  if (minDiscount) autoPostConfig.minDiscount = minDiscount;
  if (affiliateTag) autoPostConfig.affiliateTag = affiliateTag.trim();

  saveAutoPostConfig(autoPostConfig);
  console.log(`💾 [Config Atualizada] Grupo alvo: "${autoPostConfig.targetGroupName}" (${autoPostConfig.targetGroupId})`);
  res.json({ success: true, config: autoPostConfig });
});

app.post('/api/whatsapp/autopost/stop', (req, res) => {
  stopAutoPoster();
  autoPostConfig.isActive = false;
  saveAutoPostConfig(autoPostConfig);
  res.json({ success: true, config: autoPostConfig });
});

// Servir página ponte do WhatsApp (/convite e /grupo)
const bridgePath = path.join(__dirname, '..', 'pagina-convite-whatsapp');
if (fs.existsSync(bridgePath)) {
  app.use('/convite', express.static(bridgePath));
  app.use('/grupo', express.static(bridgePath));
}

// Servir frontend compilado em produção (pasta dist) se existir
const distPath = path.join(__dirname, 'dist');
if (fs.existsSync(distPath)) {
  app.use(express.static(distPath));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/convite') || req.path.startsWith('/grupo')) return next();
    res.sendFile(path.join(distPath, 'index.html'));
  });
}

app.listen(PORT, () => {
  console.log(`🚀 Minerador & Automação WhatsApp rodando em http://localhost:${PORT}`);

  // Modo 24/7 Autônomo: Inicializa o WhatsApp imediatamente
  const authDir = path.join(__dirname, '.wwebjs_auth');
  if (fs.existsSync(authDir)) {
    console.log('🔄 [Modo 24/7] Sessão salva do WhatsApp encontrada em .wwebjs_auth! Conectando automaticamente...');
  } else {
    console.log('💡 [Modo 24/7] Iniciando WhatsApp para gerar o QR Code...');
  }
  initWhatsAppClient();
  startKeepAliveEngine();
});
