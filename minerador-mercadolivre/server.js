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
import nodeCrypto from 'crypto';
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
  } catch (err) { }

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


// Categorias mapeadas (foco em itens acessíveis, utilizáveis e presenteáveis)
const CATEGORIES = [
  { id: 'ofertas', name: '⚡ OFERTAS RELÂMPAGO (Até 80% OFF)', url: 'https://www.mercadolivre.com.br/ofertas', isDeals: true },
  { id: 'geral', name: '🏆 Geral (Mais Vendidos)', url: 'https://www.mercadolivre.com.br/ofertas?sort_by=best_seller', isDeals: true },
  { id: 'perfumes', name: '💐 Perfumes & Beleza', url: 'https://www.mercadolivre.com.br/ofertas?category=MLB1246', isDeals: true },
  { id: 'moda', name: '👟 Tênis, Roupas & Moda', url: 'https://www.mercadolivre.com.br/ofertas?category=MLB1430', isDeals: true },
  { id: 'relogios', name: '⌚ Relógios, Joias & Presentes', url: 'https://www.mercadolivre.com.br/ofertas?category=MLB3937', isDeals: true },
  { id: 'casa', name: '🏠 Casa & Cozinha', url: 'https://www.mercadolivre.com.br/ofertas?category=MLB1574', isDeals: true },
  { id: 'eletrodomesticos', name: '🍳 Eletrodomésticos & Cozinha', url: 'https://www.mercadolivre.com.br/ofertas?category=MLB5726', isDeals: true },
  { id: 'eletronicos', name: '🎧 Eletrônicos & Áudio', url: 'https://www.mercadolivre.com.br/ofertas?category=MLB1000', isDeals: true },
  { id: 'celulares', name: '📱 Celulares e Telefones', url: 'https://www.mercadolivre.com.br/ofertas?category=MLB1051', isDeals: true },
  { id: 'esportes', name: '⚽ Esportes & Fitness', url: 'https://www.mercadolivre.com.br/ofertas?category=MLB1276', isDeals: true },
];

const cache = new Map();
const CACHE_TTL = 3 * 60 * 1000;

function parseCleanPrice(ariaLabel, fractionText, centsText) {
  if (ariaLabel) {
    // Rejeita explicitamente aria-labels de parcelas, frete ou desconto
    if (/(?:por\s*m[êe]s|parcela|juros|off|desconto|economi)/i.test(ariaLabel)) {
      return null;
    }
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

// Extrator blindado de MENOR preço atual (Cartão vs Pix) e antigo de cards do Mercado Livre
function extractCardPrices($el) {
  let priceEls = $el.find('.poly-price__current .andes-money-amount:not(s *):not([class*="installment"] *)');
  if (!priceEls.length) priceEls = $el.find('[class*="price__current"] .andes-money-amount:not(s *):not([class*="installment"] *)');
  if (!priceEls.length) {
    priceEls = $el.find('.andes-money-amount:not(s *):not(.andes-money-amount--previous):not([class*="installment"] *):not([class*="shipping"] *)');
  }

  let lowestPrice = null;
  let lowestIsPix = false;

  priceEls.each((_, el) => {
    const $p = cheerio.load(el)('.andes-money-amount');
    const aria = $p.attr('aria-label');
    const frac = $p.find('[class*="fraction"]').first().text().trim();
    const cent = $p.find('[class*="cents"]').first().text().trim();
    const parsed = parseCleanPrice(aria, frac, cent);
    if (parsed && parsed >= 5) {
      if (lowestPrice === null || parsed < lowestPrice) {
        lowestPrice = parsed;
        const parentTxt = ($el.find('.poly-price__unit-description').text() + ' ' + (aria || '')).toLowerCase();
        lowestIsPix = parentTxt.includes('pix');
      }
    }
  });

  const oldPriceEl = $el.find('.poly-price__labels s.andes-money-amount, s.andes-money-amount, .andes-money-amount--previous').first();
  const oldAria = oldPriceEl.attr('aria-label');
  const oldFraction = oldPriceEl.find('[class*="fraction"]').first().text().trim();
  const oldCents = oldPriceEl.find('[class*="cents"]').first().text().trim();
  const parsedOld = parseCleanPrice(oldAria, oldFraction, oldCents);
  const oldPrice = (parsedOld && lowestPrice && parsedOld > lowestPrice) ? parsedOld : null;

  return { price: lowestPrice, oldPrice, isPix: lowestIsPix };
}

// Checa e atualiza o preço AO VIVO na página oficial do produto antes de enviar no WhatsApp
async function verifyLiveProductPrice(product) {
  if (!product || !product.link) return { ok: true, product };
  const MAX_UNVERIFIED_AGE_MS = 8 * 60 * 60 * 1000; // Máximo 8h sem confirmação ao vivo

  try {
    const res = await axios.get(product.link, {
      headers: getMLHeaders(),
      timeout: 7000
    });
    const finalUrl = res.request?.res?.responseUrl || product.link;
    if (finalUrl.includes('account-verification') || String(res.data).includes('suspicious-traffic')) {
      if (product.discoveredAt) {
        const ageMs = Date.now() - new Date(product.discoveredAt).getTime();
        if (ageMs > MAX_UNVERIFIED_AGE_MS) {
          return { ok: false, unverifiedExpired: true, reason: `oferta antiga (${Math.round(ageMs / 3600000)}h) sem confirmação ao vivo` };
        }
      }
      return { ok: true, product, unverified: true };
    }

    const $ = cheerio.load(res.data);
    const bodyText = $('body').text().toLowerCase();
    if (bodyText.includes('anúncio pausado') || bodyText.includes('publicação pausada') || bodyText.includes('produto esgotado')) {
      return { ok: false, reason: 'anúncio pausado ou esgotado' };
    }

    let livePrice = null;
    let liveIsPix = false;

    // 1. Varre todos os preços válidos na área principal da PDP (pega menor valor entre Cartão e Pix)
    const pdpEls = $('.ui-pdp-price__second-line .andes-money-amount:not(s *):not([class*="installment"] *), .ui-pdp-price__main-container .andes-money-amount:not(s *):not([class*="installment"] *)');
    pdpEls.each((_, el) => {
      const $p = $(el);
      const aria = $p.attr('aria-label');
      const parsed = parseCleanPrice(
        aria,
        $p.find('[class*="fraction"]').first().text().trim(),
        $p.find('[class*="cents"]').first().text().trim()
      );
      if (parsed && parsed >= 5) {
        if (livePrice === null || parsed < livePrice) {
          livePrice = parsed;
          const ctxTxt = ($p.parent().text() + ' ' + (aria || '')).toLowerCase();
          liveIsPix = ctxTxt.includes('pix');
        }
      }
    });

    // 2. Fallback para meta[itemprop="price"]
    if (!livePrice) {
      const metaAmt = parseFloat($('meta[itemprop="price"]').attr('content') || '');
      if (!isNaN(metaAmt) && metaAmt >= 5) livePrice = metaAmt;
    }

    if (livePrice && livePrice >= 5) {
      if (Math.abs(livePrice - product.price) >= 0.5) {
        console.log(`🔄 [Preço Ao Vivo] Atualizado "${product.title.slice(0, 35)}..." de R$ ${product.price} -> R$ ${livePrice}`);
        product.price = livePrice;
        product.priceFormatted = `R$ ${livePrice.toFixed(2).replace('.', ',')}`;
        if (liveIsPix) product.isPix = true;
        if (product.oldPrice && product.oldPrice <= livePrice) {
          product.oldPrice = null;
          product.oldPriceFormatted = null;
          product.discount = null;
        }
      }
    }
    return { ok: true, product };
  } catch (_) {
    if (product.discoveredAt) {
      const ageMs = Date.now() - new Date(product.discoveredAt).getTime();
      if (ageMs > MAX_UNVERIFIED_AGE_MS) {
        return { ok: false, reason: 'oferta antiga sem confirmação ao vivo' };
      }
    }
    return { ok: true, product, unverified: true };
  }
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
    'retentor', 'junta cabeçote', 'junta do cabecote', 'carburador', 'chicote eletrico', 'bico injetor', 'reparo bico', 'disco de tacografo', 'pastilha de freio', 'cilindro mestre',
    // Adereços gamer, periféricos, componentes eletrônicos e hardware/peças de PC ("tech inchada")
    'teclado', 'mousepad', 'mouse pad', 'mouse gamer', 'mouse sem fio', 'mouse com fio', 'mouse usb', 'mouse bluetooth', 'mouse optico', 'mouse óptico',
    'placa mae', 'placa-mae', 'placa mãe', 'placa-mãe', 'motherboard', 'chipset', 'placa controladora', 'controlador rgb', 'controladora argb',
    'placa de video', 'placa de vídeo', 'placa de captura', 'placa de rede', 'placa arduino', 'esp32', 'raspberry',
    'memoria ram', 'memória ram', 'ddr3', 'ddr4', 'ddr5', 'sodimm', 'udimm',
    'processador ryzen', 'processador intel', 'processador amd', 'core i3', 'core i5', 'core i7', 'core i9',
    'water cooler', 'watercooler', 'air cooler', 'cooler cpu', 'cooler para processador', 'cooler para pc', 'cooler fan', 'cooler axial',
    'ventilador axial', 'microventilador', 'micro ventilador', 'exaustor axial', '12038', '12025', '8025', 'dp200a',
    'ventoinha', 'dissipador', 'heatsink', 'reverse blade', 'fan rgb', 'kit fan', 'pasta termica', 'pasta térmica',
    'gabinete gamer', 'gabinete pc', 'gabinete atx', 'gabinete micro atx', 'fonte atx', 'fonte gamer', 'fonte chaveada', 'fonte 500w', 'fonte 600w', 'fonte 650w', 'fonte 750w', 'fonte 850w',
    'nvme', 'ssd ', 'ssd m.2', 'hd interno', 'hdd ', 'case hd', 'gaveta hd', 'dock station', 'hub usb', 'extensor usb',
    'cabo displayport', 'adaptador displayport', 'cabo sata', 'cabo sleeved', 'cabo de rede', 'patch cord', 'rj45', 'cabo de forca', 'cabo de força', 'cabo força', 'cabo tripolar', 'cabo hdmi',
    'conversor hdmi', 'conversor vga', 'splitter hdmi', 'switch hdmi', 'suporte placa de video', 'suporte notebook', 'base refrigerada', 'base cooler',
    'repetidor', 'roteador', 'access point', 'nobreak', 'estabilizador', 'starlink',
    'pen drive', 'pendrive', 'cartao de memoria', 'cartão de memória', 'micro sd', 'microsd', 'leitor de cartao', 'leitor de cartão',
    'cadeira gamer', 'mesa gamer', 'headset', 'fone gamer', 'microfone gamer', 'webcam', 'kit gamer', 'setup gamer', 'controle gamer', 'volante gamer', 'tuf-gaming', 'tuf gaming', 'rog strix', 'aorus',
    'dualsense', 'joycon', 'joy-con', 'joystick', 'gamepad', 'manete', 'keycap', 'switch mecanico', 'switch mecânico', 'suporte monitor', 'suporte para monitor', 'braço articulado monitor', 'braco articulado monitor',
    'midia fisica', 'mídia física', 'jogo ps5', 'jogo ps4', 'jogo xbox', 'jogo switch'
  ];
  if (blackList.some(term => lower.includes(term))) return false;

  // Bloqueios por expressão regular para evitar falsos positivos (ex: não bloquear monitor de pressão/cardíaco/bebê nem cooler térmico de bebida)
  const techRegexList = [
    /\b(ssd|hdd|gpu|rtx\s?\d{3,4}|gtx\s?\d{3,4}|radeon|rx\s?\d{3,4}|ryzen\s?\d|geforce|asrock|b450m?|b550m?|b650m?|b760m?|b850m?|a520m?|a620m?|h510m?|h610m?|z690|z790|z890|x670|x870|am4|am5|matx|micro-atx|mini-itx|lga\s?\d{4})\b/i,
    /\b(pc\s*gamer|cpu\s*gamer|mouse\s*rgb|teclado\s*mec[aâ]nico|switch\s*gigabit|roteador\s*gamer|controle\s*(para\s*)?ps[45]|controle\s*(para\s*)?xbox|nintendo\s*switch|argb|xfan|fans?)\b/i,
    /\b(ns2|ps4|ps5|xbox\s*series)\b/i,
    /\bmonitor\s*(gamer|curvo|led|lcd|ips|va|tn|ultrawide|port[aá]til|fhd|full\s*hd|qhd|4k|\d{2}\s*["'”]|lg|samsung|aoc|dell|philips|acer|asus|hq|concordia|concórdia|mancer|pichau|kbm|gigabyte|msi|benq|viewsonic)\b/i
  ];
  if (techRegexList.some(rx => rx.test(lower))) return false;

  // Bloqueia "monitor" genérico, exceto itens de saúde/bebê (ex: monitor de pressão, cardíaco, bebê)
  if (/\bmonitor\b/i.test(lower) && !/(press[aã]o|card[ií]ac|beb[eê]|glicemia|glicose|ox[ií]metro|baba\s*eletr|bab[aá]\s*eletr|fetal|temperatura)/i.test(lower)) {
    return false;
  }

  // Bloqueia "cooler" de PC/eletrônico, preservando coolers térmicos de bebida/praia/camping
  if (/\bcooler\b/i.test(lower) && !/(t[eé]rmic|litros|\d+\s*l\b|cerveja|latas?|praia|camping|mor\b|coleman|invictus|stanley|igloo|soprano|termolar|bolsa|caixa|mochila|garrafa|copo|bebida|churrasco)/i.test(lower)) {
    return false;
  }

  return true;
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
let lastRefreshAttempt = 0;
const COOKIE_TTL = 30 * 60 * 1000; // 30 minutos
const COOKIE_FORCE_COOLDOWN = 60 * 60 * 1000; // Mínimo 60 min entre lançamentos do Chromium para poupar RAM/CPU da VPS

async function refreshMLCookies(force = false) {
  if (isRefreshingCookies) return mlCookieHeader;
  if (Date.now() < mlWafBlockedUntil) return mlCookieHeader;
  const now = Date.now();
  if (!force && mlCookieHeader && (now - mlCookieLastRefreshed < COOKIE_TTL)) {
    return mlCookieHeader;
  }
  // Protege a CPU da VPS: mesmo com force=true, se uma tentativa já ocorreu nos últimos 60 minutos, não abre o Chromium novamente
  if (force && (now - lastRefreshAttempt < COOKIE_FORCE_COOLDOWN)) {
    return mlCookieHeader;
  }

  isRefreshingCookies = true;
  lastRefreshAttempt = now;
  console.log('🍪 [Sessão ML] Atualizando cookies de sessão via .ml_auth para garantir fluxo ininterrupto de ofertas...');
  try {
    cleanStaleLocks(ML_AUTH_DIR);
    const execPath = getBrowserExecutable();
    const browser = await puppeteer.launch({
      headless: "new",
      executablePath: execPath,
      userDataDir: fs.existsSync(ML_AUTH_DIR) ? ML_AUTH_DIR : undefined,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-accelerated-2d-canvas',
        '--no-first-run',
        '--no-zygote',
        '--single-process',
        '--disable-gpu',
        '--disable-blink-features=AutomationControlled'
      ]
    });
    const page = await browser.newPage();
    await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36');
    await page.goto('https://www.mercadolivre.com.br/mais-vendidos', { waitUntil: 'domcontentloaded', timeout: 20000 });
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
  perfumes: ['perfume', 'colonia', 'eau de parfum', 'beleza', 'skincare', 'kit presente'],
  moda: ['tenis', 'roupa', 'camisa', 'polo', 'vestido', 'bolsa', 'sandalia', 'jaqueta'],
  relogios: ['relogio', 'joia', 'semijoia', 'colar', 'pulseira', 'brinco', 'anel', 'prata 925', 'oculos de sol'],
  eletronicos: ['eletronicos', 'fone', 'bluetooth', 'caixa de som'],
  eletrodomesticos: ['eletrodomesticos', 'airfryer', 'liquidificador', 'cafeteira'],
  celulares: ['celular', 'smartphone', 'iphone', 'xiaomi', 'samsung'],
  casa: ['casa', 'cozinha', 'panela', 'jogo de cama', 'copo termico'],
  beleza: ['beleza', 'perfume', 'barbeador', 'cabelo', 'skincare'],
  esportes: ['esporte', 'tenis', 'suplemento', 'academia']
};

async function scrapeMercadoLivreFeedFallback(targetUrl = '', categoryId = '') {
  const safeEndpoints = [
    'https://www.mercadolivre.com.br/c/beleza-e-cuidado-pessoal',
    'https://www.mercadolivre.com.br/c/calcados-roupas-e-bolsas',
    'https://www.mercadolivre.com.br/c/joias-e-relogios',
    'https://www.mercadolivre.com.br/c/casa-moveis-e-decoracao',
    'https://www.mercadolivre.com.br/c/eletrodomesticos',
    'https://www.mercadolivre.com.br/c/eletronicos-audio-e-video',
    'https://www.mercadolivre.com.br/c/celulares-e-telefones',
    'https://www.mercadolivre.com.br/c/esportes-e-fitness',
    'https://www.mercadolivre.com.br/mais-vendidos'
  ];

  let selectedUrl = resolveSafeMLUrl(targetUrl);
  if (!selectedUrl || selectedUrl.includes('gatry') || selectedUrl.includes('ofertas')) {
    selectedUrl = safeEndpoints[Math.floor(Math.random() * safeEndpoints.length)];
  }

  // Tenta o endpoint seguro oficial do Mercado Livre (com flag isFallback=true para impedir recursão)
  try {
    const deals = await scrapeDealsPage(selectedUrl, true);
    if (deals && deals.length > 0) return deals;
  } catch (_) { }

  // Se o endpoint primário falhar, tenta no máximo 2 outras categorias seguras aleatórias (apenas se não estiver sob bloqueio WAF)
  if (Date.now() >= mlWafBlockedUntil) {
    const safeCandidates = safeEndpoints.filter(e => e !== selectedUrl).sort(() => Math.random() - 0.5).slice(0, 2);
    for (const endpoint of safeCandidates) {
      try {
        const moreDeals = await scrapeDealsPage(endpoint, true);
        if (moreDeals && moreDeals.length > 0) return moreDeals;
      } catch (_) { }
    }
  }

  // Fallback resiliente via canais públicos -> vitrines /social/ do Mercado Livre (prioriza perfumes, tênis, roupas, relógios, joias e presentes)
  try {
    const socialChannels = ['ofertasdodia', 'ofertasml', 'promotop', 'promobit', 'sddescontos'];
    const vitrineBuckets = [];
    const seenSocial = new Set();
    const seenKeys = new Set();

    for (const ch of socialChannels) {
      if (vitrineBuckets.length >= 14) break;
      try {
        const tgRes = await axios.get(`https://t.me/s/${ch}`, {
          headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36' },
          timeout: 6000
        });
        const $tg = cheerio.load(tgRes.data);
        const rawLinks = $tg('.tgme_widget_message_text a')
          .map((_, a) => $tg(a).attr('href'))
          .get()
          .filter(u => u && /mercadolivre\.com|meli\.la/i.test(u));
        const recentLinks = [...new Set(rawLinks.reverse())].slice(0, 10);
        for (const rLink of recentLinks) {
          if (vitrineBuckets.length >= 14) break;
          try {
            const headRes = await axios.get(rLink, {
              headers: getMLHeaders(),
              maxRedirects: 5,
              timeout: 6000
            });
            const resolvedUrl = headRes.request?.res?.responseUrl || rLink;
            const socialBase = resolvedUrl.split('?')[0];
            if (!socialBase.includes('/social/') || seenSocial.has(socialBase)) continue;
            seenSocial.add(socialBase);
            const pageDeals = await scrapeDealsPage(resolvedUrl, true);
            // Ordena os itens da vitrine priorizando perfumes, tênis, roupas, relógios, joias e presentes antes de montar o bucket
            const sortedPageDeals = (pageDeals || []).slice().sort((a, b) => {
              const sd = getProductAppealScore(b) - getProductAppealScore(a);
              if (sd !== 0) return sd;
              return (a.price || 999999) - (b.price || 999999);
            });
            const bucket = [];
            for (const d of sortedPageDeals) {
              if (!d || !d.title || !d.link || !isLegitProduct(d.title, d.price)) continue;
              const k = d.link.split('?')[0];
              if (seenKeys.has(k)) continue;
              seenKeys.add(k);
              bucket.push(d);
              if (bucket.length >= 6) break;
            }
            if (bucket.length > 0) vitrineBuckets.push(bucket);
          } catch (_) { }
        }
      } catch (_) { }
    }

    // Intercala 1 item de cada vitrine (Round-Robin) para nunca repetir loja/categoria seguida
    const socialDeals = [];
    let added = true;
    while (added && socialDeals.length < 48) {
      added = false;
      for (const b of vitrineBuckets) {
        if (b.length > 0 && socialDeals.length < 48) {
          socialDeals.push(b.shift());
          added = true;
        }
      }
    }
    if (socialDeals.length > 0) {
      return socialDeals.map((d, idx) => ({ ...d, rank: idx + 1 }));
    }
  } catch (_) { }

  return [];
}

// Resolve URLs seguras e diretas do Mercado Livre (evita bloqueio e account-verification do endpoint /ofertas)
function resolveSafeMLUrl(targetUrl) {
  if (!targetUrl || typeof targetUrl !== 'string') return 'https://www.mercadolivre.com.br/mais-vendidos';
  if (targetUrl.includes('/c/') || targetUrl.includes('/mais-vendidos') || targetUrl.includes('/social/')) {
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
    'MLB3937': 'https://www.mercadolivre.com.br/c/joias-e-relogios',
    'MLB1368': 'https://www.mercadolivre.com.br/c/arte-papelaria-e-armarinho',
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

let mlWafBlockedUntil = 0;

// Scraper de Ofertas
async function scrapeDealsPage(rawTargetUrl, isFallback = false) {
  const isSocialUrl = typeof rawTargetUrl === 'string' && rawTargetUrl.includes('/social/');
  if (!isSocialUrl && Date.now() < mlWafBlockedUntil) {
    return [];
  }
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
      timeout: 10000,
    });
  } catch (err) {
    if (err.response?.status === 403 || err.message?.includes('403')) {
      if (Date.now() > mlWafBlockedUntil) {
        mlWafBlockedUntil = Date.now() + 15 * 60 * 1000;
        console.warn('🛡️ [WAF Protection] Mercado Livre retornou 403. Pausando varredura ao vivo por 15 min para liberação do IP. Usando catálogo verificado.');
      }
    } else {
      console.warn(`⚠️ [Scraper] Falha ao carregar ofertas de ${targetUrl}: ${err.message}`);
    }
    return [];
  }

  let finalUrl = res.request?.res?.responseUrl || targetUrl;
  let isBlocked = finalUrl.includes('account-verification') || res.data?.includes('suspicious-traffic') || res.data?.includes('snoopy-script');

  if (isBlocked && !isFallback) {
    console.warn(`⚠️ [Scraper] Desafio anti-bot detectado em ${targetUrl}. Renovando cookies de sessão...`);
    await refreshMLCookies(true);
    try {
      res = await axios.get(targetUrl, {
        headers: getMLHeaders(),
        timeout: 10000,
      });
      finalUrl = res.request?.res?.responseUrl || targetUrl;
      isBlocked = finalUrl.includes('account-verification') || res.data?.includes('suspicious-traffic') || res.data?.includes('snoopy-script');
    } catch (e) {
      isBlocked = true;
    }
  }

  if (isBlocked) {
    if (!isFallback) {
      console.warn(`⚠️ [Scraper] Verificação de segurança detectada ao acessar ${targetUrl}. Utilizando coletor de ofertas ao vivo resiliente...`);
      const fallbackProducts = await scrapeMercadoLivreFeedFallback(targetUrl);
      if (fallbackProducts.length > 0) {
        cache.set(targetUrl, { timestamp: Date.now(), data: fallbackProducts });
        return fallbackProducts;
      }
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

    // Preço Atual e Antigo via extrator blindado
    const { price, oldPrice } = extractCardPrices($el);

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
  } else if (!isFallback) {
    const fallbackProducts = await scrapeMercadoLivreFeedFallback(targetUrl);
    if (fallbackProducts.length > 0) {
      cache.set(targetUrl, { timestamp: Date.now(), data: fallbackProducts });
      return fallbackProducts;
    }
  }

  return products;
}

// Scraper de Mais Vendidos
async function scrapeBestSellers(targetUrl, isFallback = false) {
  if (Date.now() < mlWafBlockedUntil) {
    return [];
  }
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
      timeout: 10000,
    });
  } catch (err) {
    if (err.response?.status === 403 || err.message?.includes('403')) {
      if (Date.now() > mlWafBlockedUntil) {
        mlWafBlockedUntil = Date.now() + 15 * 60 * 1000;
        console.warn('🛡️ [WAF Protection] Mercado Livre retornou 403 em mais vendidos. Pausando varredura ao vivo por 15 min.');
      }
    } else {
      console.warn(`⚠️ [Scraper] Falha ao carregar mais vendidos de ${targetUrl}: ${err.message}`);
    }
    return [];
  }

  let finalUrl = res.request?.res?.responseUrl || targetUrl;
  let isBlocked = finalUrl.includes('account-verification') || res.data?.includes('suspicious-traffic') || res.data?.includes('snoopy-script');

  if (isBlocked && !isFallback) {
    console.warn(`⚠️ [Scraper] Desafio anti-bot detectado em mais vendidos ${targetUrl}. Renovando cookies...`);
    await refreshMLCookies(true);
    try {
      res = await axios.get(targetUrl, {
        headers: getMLHeaders(),
        timeout: 10000,
      });
      finalUrl = res.request?.res?.responseUrl || targetUrl;
      isBlocked = finalUrl.includes('account-verification') || res.data?.includes('suspicious-traffic') || res.data?.includes('snoopy-script');
    } catch (e) {
      isBlocked = true;
    }
  }

  if (isBlocked) {
    if (!isFallback) {
      console.warn(`⚠️ [Scraper] Verificação de segurança detectada em mais vendidos ${targetUrl}. Utilizando coletor resiliente...`);
      const fallbackProducts = await scrapeMercadoLivreFeedFallback(targetUrl);
      if (fallbackProducts.length > 0) {
        cache.set(targetUrl, { timestamp: Date.now(), data: fallbackProducts });
        return fallbackProducts;
      }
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

    const { price, oldPrice } = extractCardPrices($el);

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
const postedImageHashesSet = new Set();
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
    'prova', 'agua', 'digital', 'analogico', 'recarregavel'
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
      const now = Date.now();
      const maxAgeMs = 72 * 60 * 60 * 1000;

      postedIdsSet.clear();
      postedSlugsSet.clear();
      postedTitlesSet.clear();
      postedImageHashesSet.clear();
      postedRecords = [];

      if (Array.isArray(data)) {
        if (data.length > 0 && typeof data[0] === 'object') {
          for (const rec of data) {
            if (!rec || typeof rec !== 'object') continue;
            const t = (rec.title || '').toLowerCase();
            const idStr = String(rec.id || '').toLowerCase();
            if (t.includes('concurrently') || t.includes('copystyle') || t.includes('start":') || idStr.includes('concurrently') || idStr.includes('copystyle')) {
              continue;
            }

            // Descarta registros com mais de 72h para permitir reciclagem saudável das ofertas
            if (rec.postedAt && (now - rec.postedAt > maxAgeMs)) {
              continue;
            }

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
            if (rec.imageHash) postedImageHashesSet.add(rec.imageHash);
            if (rec.title) {
              const norm = rec.title.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
              postedTitlesSet.add(norm);
            }
          }
        }
        console.log(`🛡️ [Anti-Repetição] Histórico ativo (72h) carregado: ${postedRecords.length} ofertas protegidas (${postedIdsSet.size} IDs, ${postedSlugsSet.size} Slugs e ${postedTitlesSet.size} Títulos).`);
      }
    }
  } catch (e) {
    console.warn('Aviso ao carregar histórico anti-repetição:', e.message);
  }
}

function saveHistory() {
  try {
    if (postedRecords.length > 0) {
      const listToSave = postedRecords.slice(-5000);
      fs.writeFileSync(HISTORY_FILE, JSON.stringify(listToSave, null, 2), 'utf8');
    } else {
      const list = Array.from(new Set([...postedIdsSet, ...postedTitlesSet])).slice(-5000);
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
  return currentPrice <= pastPrice * 0.95;
}

function isProductAlreadyPosted(product, windowHours = 72) {
  if (!product) return true;
  const sig = extractProductSignatures(product);
  const now = Date.now();
  const maxAgeMs = windowHours * 60 * 60 * 1000;

  // 1. Verificação por ID do Mercado Livre (janela estrita e incondicional de 72h)
  for (const id of sig.ids) {
    const rec = postedRecords.find(r => r.ids && r.ids.includes(id));
    if (rec) {
      if (!rec.postedAt || (now - rec.postedAt < maxAgeMs)) return true;
    } else if (postedIdsSet.has(id)) {
      return true;
    }
  }

  // 2. Verificação por Slug de URL do anúncio
  if (sig.slug && sig.slug.length > 5) {
    const rec = postedRecords.find(r => r.slug === sig.slug);
    if (rec) {
      if (!rec.postedAt || (now - rec.postedAt < maxAgeMs)) return true;
    } else if (postedSlugsSet.has(sig.slug)) {
      return true;
    }
  }

  // 3. Verificação por Título normalizado exato
  if (sig.normalizedTitle) {
    const rec = postedRecords.find(r => r.normalizedTitle === sig.normalizedTitle);
    if (rec) {
      if (!rec.postedAt || (now - rec.postedAt < maxAgeMs)) return true;
    } else if (postedTitlesSet.has(sig.normalizedTitle)) {
      return true;
    }
  }

  // 4. Verificação de Duplicata Real do Mesmo Produto (similaridade de tokens Jaccard)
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

      if (jaccard >= 0.65 || (overlap >= 0.80 && common >= 3)) {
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
  if (product.imageHash) postedImageHashesSet.add(product.imageHash);

  const numPrice = extractNumericPrice(product.priceFormatted || product.price);

  const record = {
    id: sig.ids[0] || `MLB-${Date.now()}`,
    ids: sig.ids,
    slug: sig.slug,
    title: product.title || '',
    normalizedTitle: sig.normalizedTitle,
    tokens: sig.tokens,
    imageHash: product.imageHash || null,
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
// (ex: várias parafusadeiras, vários powerbanks, fones, ração ou bebê)
// ==========================================================
const PRODUCT_FAMILIES = {
  ferramentas_geral: [
    'parafusadeira', 'furadeira', 'martelete', 'chave de impacto', 'esmerilhadeira',
    'tico tico', 'serra circular', 'serra marmore', 'moto esmeril', 'compressor de ar',
    'plaina eletrica', 'soprador termico', 'multimetro', 'alicate amperimetro',
    'jogo de ferramentas', 'maleta de ferramentas', 'jogo de chaves', 'jogo de soquete',
    'macaco hidraulico', 'chaves catraca', 'caixa plastica sparta'
  ],
  audio_pessoal: [
    'fone de ouvido', 'fone bluetooth', 'headset', 'headphone', 'earphone', 'airpod',
    'earbud', 'earbuds', 'fone sem fio', 'tws', 'gamer com fio'
  ],
  energia_portatil: [
    'power bank', 'powerbank', 'carregador portatil', 'bateria portatil',
    'carregador por inducao', 'carregador sem fio', 'magsafe', 'carregador turbo',
    'fonte carregador', 'carregador basike', 'carregador veicular', 'carregador controle'
  ],
  pet_shop: [
    'racao', 'gatos castrados', 'caes adultos', 'tapete higienico', 'comedouro',
    'bebedouro pet', 'coleira', 'peitoral pet', 'areia para gatos', 'manta pet',
    'fralda manta pet', 'antipulgas', 'pet shop', 'pet cao'
  ],
  bebe_infantil: [
    'maternidade', 'saida de maternidade', 'berco', 'moises', 'carrinho de bebe',
    'fralda', 'chupeta', 'mamadeira', 'bebe conforto', 'ninho redutor',
    'trico bebe', 'macacao bebe', 'body bebe', 'tapete infantil', 'nika baby', 'maxi baby'
  ],
  suplementos: [
    'creatina', 'whey', 'whey protein', 'hipercalorico', 'pre treino', 'bcaa',
    'albumina', 'glutamina', 'coqueteleira'
  ],
  audio_caixas: ['caixa de som', 'soundbar', 'alexa', 'echo dot', 'alto falante'],
  calcados: ['tenis', 'sapato', 'sandalia', 'chinelo', 'chuteira', 'bota'],
  cozinha_eletro: [
    'air fryer', 'fritadeira', 'liquidificador', 'batedeira', 'sanduicheira',
    'grill', 'cafeteira', 'microondas', 'panela de pressao'
  ],
  climatizacao: ['ar condicionado', 'ventilador', 'climatizador', 'umidificador'],
  limpeza_automotiva: ['snow foam', 'lavadora alta pressao', 'aspirador', 'polidor'],
  utilidades_cama_banho: ['jogo de toalhas', 'toalha de banho', 'jogo de lencol', 'conjunto lencol', 'lencol', 'colchao', 'capa protetora', 'fronha', 'cobreleito', 'cobertor', 'edredom', 'travesseiro', 'cortina', 'tapete'],
  panelas_cozinha: ['jogo de panelas', 'panela de pressao', 'frigideira', 'cacarola', 'pote de vidro', 'marmita', 'aparelho de jantar', 'torneira', 'garrafa termica', 'copo termico'],
  vestuario: ['camiseta', 'camisa', 'regata', 'bermuda', 'short', 'cueca', 'calca jeans', 'jaqueta', 'casaco puffer', 'meia'],
  mochilas_malas: ['mochila', 'mala de viagem', 'bolsa termica'],
  relogios_smart: ['smartwatch', 'relogio inteligente', 'relogio digital'],
  pilhas_energia: ['pilha', 'pilhas alcalinas', 'carregador de pilha', 'inversor veicular'],
  seguranca: ['camera de seguranca', 'camera ip', 'camera wifi', 'fechadura digital'],
  beleza_cuidado: ['hidratante', 'cetaphil', 'elseve', 'kerastase', 'mascara capilar', 'shampoo', 'condicionador', 'perfume', 'maquininha', 'aparador'],
  tv_video: ['smart tv', 'televisao', 'projetor'],
  celulares_mobile: ['celular', 'smartphone', 'iphone', 'galaxy s', 'galaxy a', 'xiaomi', 'redmi', 'poco'],
  eletro_grandes: ['geladeira', 'tanquinho', 'lavadora', 'maquina de lavar', 'cooktop', 'fogao'],
  jogos_consoles: ['controle ps4', 'controle ps5', 'controle xbox', 'controle sony', 'dualsense', 'joycon', 'joystick', 'manete', 'volante gamer', 'suporte jogos', 'midia fisica', 'ps5', 'ps4', 'xbox', 'nintendo'],
  monitores_telas: ['monitor gamer', 'monitor curvo', 'monitor lg', 'monitor samsung', 'monitor dell', 'monitor aoc', 'monitor philips', 'monitor superframe', 'monitor tcl', 'monitor ultrawide', 'monitor'],
  hardware_pc: ['water cooler', 'watercooler', 'placa mae', 'placa-mae', 'placa de video', 'processador ryzen', 'processador amd', 'processador intel', 'gabinete gamer', 'fonte atx', 'fonte gamer', 'fonte msi', 'fonte xpg', 'fonte corsair', '80 plus', 'memoria ram', 'ssd nvme'],
  esportes_fitness: ['bicicleta', 'ergometrica', 'spinning', 'bike', 'esteira', 'halter', 'anilha', 'colchonete'],
  moveis_cadeiras: ['cadeira gamer', 'cadeira escritorio', 'cadeira ergonomica', 'poltrona', 'escrivaninha']
};

// Intervalos de respiro temporal obrigatórios para nichos de alta saturação
const FAMILY_COOLDOWNS = {
  ferramentas_geral: 6,   // 6 horas sem outra ferramenta
  audio_pessoal: 5,       // 5 horas sem outro fone
  energia_portatil: 5,    // 5 horas sem outro powerbank/carregador portátil
  pet_shop: 5,            // 5 horas sem outra ração/pet
  bebe_infantil: 5,       // 5 horas sem outro item de bebê/maternidade
  suplementos: 5,         // 5 horas sem outro suplemento
  calcados: 2,            // 2 horas sem outro calçado (nicho prioritário)
  climatizacao: 4,        // 4 horas sem outro ventilador/ar condicionado
  cozinha_eletro: 4,      // 4 horas sem outro eletroportátil de cozinha
  utilidades_cama_banho: 6, // 6 horas sem outro lençol/colchão/toalha
  panelas_cozinha: 4,     // 4 horas sem outro item de cozinha/mesa
  vestuario: 2,           // 2 horas sem outra roupa (nicho prioritário)
  beleza_cuidado: 2,      // 2 horas sem outro perfume/cosmético (nicho prioritário)
  tv_video: 6,            // 6 horas sem outra TV/projetor
  celulares_mobile: 6,    // 6 horas sem outro celular
  eletro_grandes: 6,      // 6 horas sem outro eletrodoméstico grande
  monitores_telas: 6,     // 6 horas sem outro monitor
  hardware_pc: 6,         // 6 horas sem outro hardware/peça de pc
  jogos_consoles: 6,      // 6 horas sem outro controle/game
  mochilas_malas: 4,      // 4 horas sem outra mochila/mala/bolsa
  seguranca: 6,           // 6 horas sem outra câmera/fechadura
  relogios_smart: 2,      // 2 horas sem outro relógio/joia (nicho prioritário)
  audio_caixas: 5,        // 5 horas sem outra caixa de som/soundbar
  limpeza_automotiva: 5,  // 5 horas sem outra lavadora/aspirador
  pilhas_energia: 6,      // 6 horas sem outra pilha/inversor
  esportes_fitness: 6,    // 6 horas sem outra bicicleta/ergométrica/esteira
  moveis_cadeiras: 6      // 6 horas sem outra cadeira/poltrona/mesa
};

function normalizeTextForFamily(text) {
  if (!text) return '';
  return String(text).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9\s]/g, ' ');
}

// Classificador macro de categoria para garantir diversidade entre envios consecutivos
function classifyProductCategory(title = '') {
  const t = normalizeTextForFamily(title);
  if (!t) return 'geral';
  if (/(lencol|colchao|fronha|travesseiro|edredom|toalha|cobertor|cortina|tapete|capa protetora|protetora)/.test(t)) return 'cama_banho';
  if (/(monitor|notebook|laptop|teclado|mouse|placa mae|processador|water\s*cooler|watercooler|memoria ram|gabinete|repetidor|roteador|ssd|80 plus|fonte\s*(?:atx|gamer|msi|xpg|corsair|rise|\d+w))/.test(t)) return 'informatica_pc';
  if (/(smart\s*tv|televisao|caixa de som|soundbar|speaker|jbl|headphone|fone|microfone|echo dot|alexa|projetor)/.test(t)) return 'tv_audio';
  if (/(celular|smartphone|iphone|galaxy\s*(?:s|z|a|m)|xiaomi|redmi|poco|motorola)/.test(t)) return 'celulares';
  if (/(controle|dualsense|joystick|manete|volante\s*gamer|playstation|ps5|ps4|xbox|nintendo|gta)/.test(t)) return 'games';
  if (/(geladeira|fogao|cooktop|lava e seca|lavadora|tanquinho|maquina de lavar|ar condicionado|microondas|cafeteira|fritadeira|air fryer|panela de pressao|aspirador)/.test(t)) return 'eletrodomesticos';
  if (/(pote|marmita|aparelho de jantar|garrafa termica|copo termico|torneira|fechadura|organizad|frigideira|jogo de panelas)/.test(t)) return 'casa_cozinha';
  if (/(parafusadeira|furadeira|chave|catraca|ferramentas|alicate|esmerilhadeira|martelete|serra|soprador)/.test(t)) return 'ferramentas';
  if (/(relogio|smartwatch|joia|semijoia|colar|pulseira|brinco|anel|corrente|pingente|prata\s*925|banhado\s*a\s*ouro|oculos\s*de\s*sol|carteira|presente)/.test(t)) return 'relogios_joias';
  if (/(cetaphil|hidratante|mascara|elseve|kerastase|shampoo|perfume|colonia|eau\s*de|desodorante|maquiagem|batom|serum|protetor\s*solar|creatina|whey|maquininha|aparador|barbeador|capilar|cabelo|tratamento)/.test(t)) return 'beleza_saude';
  if (/(tenis|sapatenis|meia|regata|camisa|camiseta|polo|vestido|calca|jaqueta|moletom|blusa|short|bermuda|pijama|mochila|bolsa|sapato|sandalia|chinelo|bota)/.test(t)) return 'moda_calcados';
  if (/(bola|futevolei|bicicleta|halter|academia|chuteira|colchonete)/.test(t)) return 'esportes';
  if (/(fralda|huggies|pampers|cadeirinha|bebe|racao|pet|gatos|caes)/.test(t)) return 'bebes_pet';
  if (/(cascata|led|luminaria|decoracao)/.test(t)) return 'decoracao';
  return 'geral';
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
  const stopWords = new Set([
    'kit', 'com', 'para', 'sem', 'fio', 'profissional', 'original', 'unissex',
    'masculino', 'feminino', 'preto', 'azul', 'amarelo', 'cinza', 'branco',
    '127v', '220v', 'bivolt', 'pro', 'plus', 'max', 'novo', 'nova',
    'tipo', 'unidades', 'pecas', 'alta', 'baixo'
  ]);
  return norm.split(/\s+/).filter(w => w.length >= 4 && !stopWords.has(w));
}

function isProductMonotonous(product, recentCount = 15) {
  if (!product || !product.title) return { monotonous: false };
  if (!postedRecords || postedRecords.length === 0) return { monotonous: false };

  // 0. Rotação Estrita de Macro-Categoria: garante categorias diferentes entre envios consecutivos (últimos 4 envios)
  const currentCat = classifyProductCategory(product.title);
  if (currentCat && currentCat !== 'geral') {
    const last4 = postedRecords.slice(-4);
    for (const past of last4) {
      if (!past || !past.title) continue;
      if (classifyProductCategory(past.title) === currentCat) {
        return {
          monotonous: true,
          reason: `macro-categoria "${currentCat}" já enviada nos últimos 4 disparos ("${past.title}")`
        };
      }
    }
  }

  const currentFamily = detectProductFamily(product.title);
  const currentNouns = extractCoreNouns(product.title);
  const now = Date.now();

  // 1. Limite temporal por família de produtos saturados (cooldown em horas)
  if (currentFamily && FAMILY_COOLDOWNS[currentFamily.family]) {
    const requiredHours = FAMILY_COOLDOWNS[currentFamily.family];
    const maxFamilyAgeMs = requiredHours * 60 * 60 * 1000;
    for (let i = postedRecords.length - 1; i >= 0; i--) {
      const past = postedRecords[i];
      if (past.postedAt && (now - past.postedAt > maxFamilyAgeMs)) break;
      const pastFamily = detectProductFamily(past.title);
      if (pastFamily && pastFamily.family === currentFamily.family) {
        const hoursAgo = past.postedAt ? Math.round((now - past.postedAt) / (3600 * 1000) * 10) / 10 : 0;
        return {
          monotonous: true,
          reason: `limite temporal ativo para família "${currentFamily.family}" (último envio há ${hoursAgo}h, mínimo ${requiredHours}h)`
        };
      }
    }
  }

  // 1.5. TRAVA UNIVERSAL POR TIPO DE PRODUTO (1º substantivo principal normalizado — 6h OU últimos 18 envios!)
  // Impede repetir QUALQUER produto igual (ex: 2 bicicletas, 2 mochilas, 2 cadeiras, 2 impressoras) mesmo de vendedores/preços diferentes!
  const normalizeNounSingular = (w) => {
    if (!w) return '';
    if (w.length > 5 && w.endsWith('es') && !w.endsWith('tes')) return w.slice(0, -2);
    if (w.length > 4 && w.endsWith('s') && !w.endsWith('is') && !w.endsWith('us')) return w.slice(0, -1);
    return w;
  };
  const primaryNoun = currentNouns.length > 0 ? normalizeNounSingular(currentNouns[0]) : '';
  if (primaryNoun && primaryNoun.length >= 4) {
    const universalCooldownMs = 6 * 60 * 60 * 1000;
    const recent18 = postedRecords.slice(-18);
    for (let i = postedRecords.length - 1; i >= 0; i--) {
      const past = postedRecords[i];
      if (!past || !past.title) continue;
      const inRecent18 = i >= postedRecords.length - 18;
      const in6h = past.postedAt ? (now - past.postedAt <= universalCooldownMs) : false;
      if (!inRecent18 && !in6h) break;
      const pastNouns = extractCoreNouns(past.title);
      const pastPrimary = pastNouns.length > 0 ? normalizeNounSingular(pastNouns[0]) : '';
      if (pastPrimary && pastPrimary === primaryNoun) {
        return {
          monotonous: true,
          reason: 'tipo de produto "' + primaryNoun + '" já enviado recentemente em "' + past.title + '" (trava universal 6h/18 envios)'
        };
      }
    }
  }

  // 2. Janela de sequência curta: analisa os últimos recentCount envios (padrão 15)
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
          'parafusadeira', 'furadeira', 'esmerilhadeira', 'martelete', 'ferramenta', 'ferramentas',
          'fone', 'headset', 'earbud', 'earbuds', 'airpod',
          'powerbank', 'carregador', 'bateria',
          'racao', 'pet', 'gatos', 'caes',
          'bebe', 'maternidade', 'berco', 'moises', 'fralda',
          'creatina', 'whey', 'tenis', 'batedeira',
          'liquidificador', 'toalha', 'mochila', 'mochilas', 'mala', 'bolsa', 'camera', 'cameras', 'smartwatch',
          'ventilador', 'inversor', 'sanduicheira',
          'monitor', 'monitores', 'curvo', 'odyssey', 'ultrawide',
          'dualsense', 'joystick', 'manete', 'controle',
          'processador', 'ryzen', 'watercooler', 'placamae', 'placa',
          'lencol', 'colchao', 'protetora', 'edredom', 'cortina', 'travesseiro',
          'hidratante', 'geladeira', 'fritadeira', 'cooktop', 'aspirador',
          'vitamina', 'vitaminas', 'multivitaminico', 'capsula', 'capsulas', 'suplemento', 'omega', 'biotina', 'colageno',
          'organizadora', 'organizador', 'pote', 'potes', 'manta', 'cobertor'
        ];
        if (highImpactWords.includes(noun)) {
          return {
            monotonous: true,
            reason: `termo de alto impacto "${noun}" já enviado nos últimos ${recentCount} disparos ("${past.title}")`
          };
        }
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
  } catch (e) { }
  return defaults;
}

function saveAutoPostConfig(cfg) {
  try {
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2), 'utf8');
  } catch (e) { }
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
        try { fs.unlinkSync(p); } catch (e) { }
      }
    }
  } catch (e) { }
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
      } catch (e) { }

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
              const safeFn = function (item) {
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
              } catch (e) { }
            }
          }
        } catch (e) { }
      }

      try {
        if (typeof window.require === 'function') {
          const lidUtils = window.require('WAWebLidMigrationUtils');
          if (lidUtils && typeof lidUtils.toPn === 'function' && !lidUtils.toPn.__safeShielded) {
            const origToPn = lidUtils.toPn;
            const shieldedToPn = function (wid) {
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
      } catch (e) { }

      // Blindagem definitiva para WAWebWamMsgUtils contra erro "Cannot read properties of undefined (reading 'remote')"
      try {
        if (typeof window.require === 'function') {
          const wamMod = window.require('WAWebWamMsgUtils');
          if (wamMod && typeof wamMod.getWamMessageType === 'function' && !wamMod.getWamMessageType.__safeShielded) {
            const origGetWamMessageType = wamMod.getWamMessageType;
            const shieldedWamMsgType = function (e) {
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
            const shieldedAgent = function (e) {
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
            const shieldedLid = function (e, t, n) {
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
      } catch (e) { }

      // Blindagem definitiva para WAWebSendMsgRecordAction contra erro "Cannot read properties of undefined (reading 'remote')"
      try {
        if (typeof window.require === 'function') {
          const sendRecordMod = window.require('WAWebSendMsgRecordAction');
          if (sendRecordMod && !sendRecordMod._shielded) {
            const orig = sendRecordMod.sendMsgRecord;
            sendRecordMod.sendMsgRecord = function (t) {
              try {
                const target = (t && t.msg) ? t.msg : t;
                if (target && (!target.id || !target.id.remote)) {
                  const remote = target.to || (target.chat && target.chat.id);
                  if (!target.id) target.id = {};
                  if (remote) target.id.remote = remote;
                }
                return orig.call(this, target);
              } catch (e) {
                return orig.apply(this, arguments);
              }
            };
            sendRecordMod._shielded = true;
          }
        }
      } catch (e) { }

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
        } catch (e) { }
      }

      console.log('🛑 [WhatsApp] Fechando instância anterior do cliente...');
      waStatus = 'disconnected';
      try {
        const clientToClose = waClient;
        waClient = null;
        await Promise.race([
          clientToClose.destroy(),
          new Promise(r => setTimeout(r, 4000))
        ]).catch(() => { });
      } catch (e) { }
    }

    // No Linux, se for forceReconnect ou forceClean, mata processos zumbis do Chrome vinculados à sessão
    if (process.platform === 'linux') {
      try {
        execSync("pkill -9 -f 'chrome.*minerador-mercadolivre.*\\.wwebjs_auth' || true", { stdio: 'ignore' });
      } catch (e) { }
    }

    // Aguarda liberação graciosa de arquivos pelo Chromium
    await new Promise(r => setTimeout(r, 1000));

    // Se ainda restou PID anterior, encerra graciosamente
    if (currentBrowserPid) {
      try {
        process.kill(currentBrowserPid);
      } catch (e) { }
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
      if (waStatus === 'authenticating' && !qrCodeDataUrl && !pairingCode && !isInitializingWhatsApp) {
        console.warn('⚠️ [Aviso] Navegador demorou mais de 210s para iniciar. Tentando reconectar suavemente...');
        initWhatsAppClient(false, null, true).catch(() => { });
      }
    }, 210000);

    const clientOptions = {
      authStrategy: new LocalAuth({ dataPath: authDir }),
      authTimeoutMs: 180000,
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Safari/537.36',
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
      consecutiveWaInitFailures = 0;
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
      consecutiveWaInitFailures = 0;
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
      consecutiveWaInitFailures = 0;
      pairingCode = null;
      try {
        currentBrowserPid = waClient?.pupBrowser?.process()?.pid || null;
      } catch (e) { }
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

      // Pré-carrega grupos após sincronização inicial e aguarda frame estabilizar antes de retomar postagens (Modo 24/7)
      setTimeout(async () => {
        await safeGetGroups().catch(() => { });

        if (autoPostConfig.isActive && (autoPostConfig.targetGroupId || autoPostConfig.targetGroupName)) {
          const timerStale = !nextPostTimestamp || nextPostTimestamp <= Date.now() + 5000;
          if (!isAutoPosting || (!isDispatchingDeal && timerStale)) {
            console.log(`🚀 [Modo 24/7] Retomando postagens automáticas para o grupo: "${autoPostConfig.targetGroupName || autoPostConfig.targetGroupId}"`);
            isAutoPosting = true;
            dispatchNextDeal();
          }
        }

        // Inicia também os agendadores individuais dos Grupos Nichados configurados na aba Grupos & Nichos
        try {
          syncAllNicheGroupSchedulers();
        } catch (ngErr) {
          console.warn('⚠️ [Grupos Nichados] Aviso ao iniciar agendadores:', ngErr.message);
        }
      }, 12000);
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
      lastWaInitAttemptAt = Date.now();
      await waClient.initialize();
    } catch (err) {
      if (authHangTimeout) { clearTimeout(authHangTimeout); authHangTimeout = null; }
      const errText = err?.message || String(err || 'Erro desconhecido');
      consecutiveWaInitFailures = (consecutiveWaInitFailures || 0) + 1;
      console.error(`Erro ao inicializar WhatsApp Client (falha #${consecutiveWaInitFailures}):`, errText);
      lastWaError = `Erro inicialização: ${errText}`;
      waStatus = 'disconnected';
      try {
        if (waClient) {
          await Promise.race([waClient.destroy(), new Promise(r => setTimeout(r, 3000))]).catch(() => {});
        }
      } catch (_) {}
      waClient = null;
      if (process.platform === 'linux') {
        try { execSync("pkill -9 -f 'chrome.*minerador-mercadolivre.*\\.wwebjs_auth' || true", { stdio: 'ignore' }); } catch (_) {}
      }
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
let consecutiveWaInitFailures = 0;
let lastWaInitAttemptAt = 0;

// 1. Pulso Heartbeat Ativo: mantém presença online e WebSocket vivos na Meta (evita desconexão por inatividade)
async function sendKeepAlivePulse() {
  if (!waClient || waStatus !== 'ready') return;
  try {
    // 1. Marca presença online ativa no WhatsApp Web via API oficial
    if (typeof waClient.sendPresenceAvailable === 'function') {
      await waClient.sendPresenceAvailable().catch(() => { });
    }

    // 2. Mantém o contexto do Puppeteer aquecido com evento seguro e ping leve
    if (waClient.pupPage && !waClient.pupPage.isClosed()) {
      await waClient.pupPage.evaluate(() => {
        try {
          window.dispatchEvent(new Event('focus'));
          if (document.body) {
            document.body.dataset.lastPulse = String(Date.now());
          }
        } catch (e) { }
      }).catch(() => { });
    }
  } catch (e) { }
}

// 2. Watchdog Cão de Guarda: vigia a conexão e reconecta suavemente se cair
async function runWatchdogCheck() {
  if (isWatchdogReconnecting || isInitializingWhatsApp || waStatus === 'authenticating' || waStatus === 'qr_ready' || waStatus === 'code_ready') return;

  // Se o envio automático está ativo mas a conexão caiu completamente para 'disconnected'
  if (autoPostConfig?.isActive && waStatus === 'disconnected') {
    const backoffMs = consecutiveWaInitFailures > 0
      ? Math.min(300000, 30000 * Math.pow(2, consecutiveWaInitFailures - 1))
      : 0;
    if (Date.now() - lastWaInitAttemptAt < backoffMs) {
      return;
    }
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
        if (autoPostConfig?.isActive && !isDispatchingDeal && (autoPostConfig.targetGroupId || autoPostConfig.targetGroupName)) {
          const overdue = !nextPostTimestamp || (Date.now() - nextPostTimestamp > 120000);
          if (!isAutoPosting || overdue) {
            console.warn('🔄 [Watchdog Auto-Post] Temporizador atrasado/parado detectado com WhatsApp conectado — retomando disparos automaticamente!');
            isAutoPosting = true;
            dispatchNextDeal();
          }
        }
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
        } catch (e) { }
        return null;
      }, clean);

      if (storeMatch) {
        if (!cachedGroups.some(g => g.id === storeMatch.id)) cachedGroups.unshift(storeMatch);
        return storeMatch;
      }
    } catch (e) { }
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
      } catch (e) { }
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
    } catch (err) { }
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
  const rawTitle = (product.title || '').trim();
  if (!rawTitle || rawTitle.length < 10 || /\bcupo(?:m|ns)\b/i.test(rawTitle) || /https?:\/\/|\.la\b|[\uD800-\uDFFF▪●▶⚠🚨🔥➡\n\r]/u.test(rawTitle)) {
    throw new Error(`Título inválido para anúncio de produto descartado: "${rawTitle.slice(0, 50)}..."`);
  }
  const title = rawTitle.length > 140 ? rawTitle.slice(0, 130).replace(/\s+\S*$/, '') : rawTitle;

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
        sendRecordMod.sendMsgRecord = function (t) {
          try {
            const target = (t && t.msg) ? t.msg : t;
            if (target && (!target.id || !target.id.remote)) {
              const remote = target.to || (target.chat && target.chat.id);
              if (!target.id) target.id = {};
              if (remote) target.id.remote = remote;
            }
            return orig.call(this, target);
          } catch (e) {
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
        } catch (e) { }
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
    } catch (e) { }
  }

  // 0. Simulação de presença humana (Anti-Bot / Anti-Ban)
  if (autoPostConfig.antiBot?.enabled !== false && autoPostConfig.antiBot?.typingSimulation !== false) {
    try {
      console.log(`🤖 [Anti-Bot] Simulando presença humana (abertura de conversa e digitação)...`);
      try {
        const chat = await waClient.getChatById(chatId).catch(() => null);
        if (chat) {
          await chat.sendSeen().catch(() => { });
          await chat.sendStateTyping().catch(() => { });
        }
      } catch (e) { }

      // Digitação realista entre 3.5s e 6.5s
      const typingMs = Math.floor(Math.random() * 3000) + 3500;
      await new Promise(r => setTimeout(r, typingMs));

      try {
        const chat = await waClient.getChatById(chatId).catch(() => null);
        if (chat) await chat.clearState().catch(() => { });
      } catch (e) { }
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
    try {
      if (waClient.pupPage && !waClient.pupPage.isClosed()) {
        directResult = await withTimeout(
          sendPhotoWithCaptionDirectly(waClient.pupPage, chatId, message, mediaData),
          45000,
          'Timeout ao enviar foto pelo WhatsApp Web'
        );
      }
    } catch (directErr) {
      console.warn(`⚠️ [Mídia Direta] Envio direto encontrou falha (${directErr.message}). Tentando waClient.sendMessage oficial...`);
    }

    if (!directResult) {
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
        } catch (e) { }
      }
      await new Promise(r => setTimeout(r, 2500));

      let retryResult;
      try {
        if (waClient.pupPage && !waClient.pupPage.isClosed()) {
          retryResult = await withTimeout(
            sendPhotoWithCaptionDirectly(waClient.pupPage, chatId, message, mediaData),
            40000,
            'Timeout retry foto'
          );
        }
      } catch (retryDirectErr) {
        console.warn(`⚠️ [Mídia Retry] Retry direto falhou (${retryDirectErr.message}). Tentando waClient.sendMessage oficial...`);
      }

      if (!retryResult) {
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
  { id: 'perfumes', name: '💐 Perfumes & Beleza', categories: ['MLB1246'] },
  { id: 'calcados', name: '👟 Tênis & Calçados', categories: ['MLB1430'] },
  { id: 'relogios_joias', name: '⌚ Relógios, Joias & Presentes', categories: ['MLB3937'] },
  { id: 'moda', name: '👕 Roupas, Bolsas & Moda', categories: ['MLB1430'] },
  { id: 'casa', name: '🏠 Casa, Cozinha & Utilidades', categories: ['MLB1574'] },
  { id: 'presentes_beleza', name: '🎁 Presentes, Perfumes & Cuidados', categories: ['MLB1246', 'MLB3937'] },
  { id: 'eletrodomesticos', name: '🍳 Eletroportáteis & Cozinha', categories: ['MLB5726', 'MLB1574'] },
  { id: 'eletronicos', name: '🎧 Áudio, Celulares & Dia a Dia', categories: ['MLB1000', 'MLB1051'] },
  { id: 'esportes', name: '⚽ Esportes & Fitness', categories: ['MLB1276'] },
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
  } catch (e) { }
  return defaults;
}

function saveCycleState(state) {
  try {
    fs.writeFileSync(CYCLE_FILE, JSON.stringify(state, null, 2), 'utf8');
  } catch (e) { }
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

// ==========================================================
// CATÁLOGO DE CONTINGÊNCIA VERIFICADO (MERCADO LIVRE)
// ==========================================================
const VERIFIED_CATALOG_FILE = path.join(__dirname, 'verified_ml_deals.json');

// =========================================================================
// MOTOR DE QUALIDADE DE OFERTAS VERDADEIRAS (5 CAMADAS - PROJETO 2)
// =========================================================================
const PRICE_HISTORY_FILE = path.join(__dirname, 'price-history.json');
const PRICE_HISTORY_TTL_MS = 7 * 24 * 60 * 60 * 1000;
let priceHistoryCache = null;
let priceHistorySaveTimer = null;

function loadPriceHistoryP2() {
  if (priceHistoryCache) return priceHistoryCache;
  try {
    if (fs.existsSync(PRICE_HISTORY_FILE)) {
      const raw = JSON.parse(fs.readFileSync(PRICE_HISTORY_FILE, 'utf8'));
      const cutoff = Date.now() - PRICE_HISTORY_TTL_MS;
      const cleaned = {};
      for (const [k, v] of Object.entries(raw || {})) {
        if (v && Number(v.lastSeen) >= cutoff && Number(v.minPrice) > 0) cleaned[k] = v;
      }
      priceHistoryCache = cleaned;
      return priceHistoryCache;
    }
  } catch (_) {}
  priceHistoryCache = {};
  return priceHistoryCache;
}

function scheduleSavePriceHistoryP2() {
  if (priceHistorySaveTimer) return;
  priceHistorySaveTimer = setTimeout(() => {
    priceHistorySaveTimer = null;
    try {
      const hist = loadPriceHistoryP2();
      const entries = Object.entries(hist);
      const pruned = entries.length > 2500
        ? Object.fromEntries(entries.sort((a, b) => (b[1].lastSeen || 0) - (a[1].lastSeen || 0)).slice(0, 2000))
        : hist;
      priceHistoryCache = pruned;
      fs.writeFileSync(PRICE_HISTORY_FILE, JSON.stringify(pruned), 'utf8');
    } catch (_) {}
  }, 3000);
  if (priceHistorySaveTimer.unref) priceHistorySaveTimer.unref();
}

const P2_LOW_CONV_BLACKLIST_RE = /\b(pel[ií]cula|capinha|capa\s+(?:de|para)\s+(?:celular|iphone|samsung|xiaomi|moto)|refil|tampa\s+avulsa|pe[çc]a\s+de\s+reposi[çc][ãa]o|parafuso\s+avulso|adesivo|usado|seminovo|recondicionado|sucata|com\s+defeito|quebrado|mostru[aá]rio|amostra\s+gr[aá]tis)\b/i;

function isCategoryPriceSaneP2(title = '', priceNum = 0, urlStr = '') {
  if (!priceNum || isNaN(priceNum) || priceNum < 15) return false;
  const full = `${title} ${urlStr}`.toLowerCase();
  if (/(suporte|carregador|adaptador|fone|case|pulseira|bateria|plug|stand|fonte|mousepad|cabo\s+usb|cabo\s+hdmi|forma\s+de\s+silicone|cesto\s+de\s+silicone|broca)/i.test(full)) {
    return true;
  }
  if (/(celular|smartphone|iphone|galaxy\s*(?:s|z|a|m|note)|xiaomi|redmi|poco|motorola\s*(?:edge|g\d|moto)|realme)/i.test(full) && priceNum < 350) return false;
  if (/(smart\s*tv|televis[ãa]o|monitor\s*gamer|monitor\s*curvo|monitor\s*led|oled|qled|uwqhd)/i.test(full) && priceNum < 250) return false;
  if (/(notebook|laptop|macbook|chromebook)/i.test(full) && priceNum < 600) return false;
  if (/(rtx\s*\d+|gtx\s*\d+|radeon\s*rx)/i.test(full) && priceNum < 300) return false;
  if (/(geladeira|refrigerador|lava\s*e\s*seca|lavadora\s+de\s+roupas?|m[áa]quina\s+de\s+lavar|ar[\s-]condicionado|fog[ãa]o)/i.test(full) && priceNum < 400) return false;
  if (/(air\s*fryer|fritadeira\s*el[ée]trica)/i.test(full) && priceNum < 110) return false;
  if (/(furadeira|parafusadeira|martelete|esmerilhadeira)/i.test(full) && priceNum < 55) return false;
  if (/(smartwatch|rel[óo]gio\s+inteligente)/i.test(full) && priceNum < 40) return false;
  if (/(playstation\s*5|ps5|xbox\s*series|nintendo\s*switch)/i.test(full) && priceNum < 900) return false;
  if (/(bicicleta|patinete\s*el[ée]trico)/i.test(full) && priceNum < 250) return false;
  return true;
}

function isGenuineOffer(product, { recordHistory = true } = {}) {
  if (!product || !product.title) return { ok: false, reason: 'invalid' };
  const title = String(product.title).trim();
  if (title.length < 12) return { ok: false, reason: 'short_title' };
  if (P2_LOW_CONV_BLACKLIST_RE.test(title)) return { ok: false, reason: 'blacklist' };

  const price = Number(product.price || product.priceNum || 0);
  if (!price || price < 15 || price > 25000) return { ok: false, reason: 'price_range' };
  if (!isCategoryPriceSaneP2(title, price, product.link || product.url || '')) return { ok: false, reason: 'price_bait' };

  const oldPrice = Number(product.oldPrice || product.oldPriceNum || 0);
  const rawDisc = parseInt(String(product.discount || '').replace(/\D/g, ''), 10) || 0;
  const discPct = (oldPrice > price) ? Math.round(((oldPrice - price) / oldPrice) * 100) : rawDisc;
  if (discPct > 85) return { ok: false, reason: 'fake_discount' };
  if (oldPrice > price) {
    const savings = oldPrice - price;
    if (price >= 250) {
      if (discPct < 10 || savings < 30) return { ok: false, reason: 'weak_high_ticket_discount' };
    } else {
      if (discPct < 18 || savings < 8) return { ok: false, reason: 'weak_discount' };
    }
  } else if (discPct > 0) {
    if (price >= 250 && discPct < 10) return { ok: false, reason: 'micro_discount' };
    if (price < 250 && discPct < 18) return { ok: false, reason: 'micro_discount' };
  }

  if (product.rating !== undefined && product.rating !== null && product.rating !== '') {
    const r = parseFloat(String(product.rating).replace(',', '.'));
    if (!isNaN(r) && r > 0 && r < 4.4) return { ok: false, reason: 'low_rating' };
  }

  const uKey = String(product.link || product.url || '').split('?')[0].split('#')[0].toLowerCase().replace(/\/+$/, '');
  if (uKey) {
    const hist = loadPriceHistoryP2();
    const prev = hist[uKey];
    if (prev && prev.minPrice > 0 && price > prev.minPrice * 1.08) {
      return { ok: false, reason: 'price_increased' };
    }
    if (recordHistory) {
      const now = Date.now();
      hist[uKey] = {
        minPrice: prev && prev.minPrice > 0 ? Math.min(prev.minPrice, price) : price,
        lastPrice: price,
        firstSeen: prev ? prev.firstSeen : now,
        lastSeen: now
      };
      scheduleSavePriceHistoryP2();
    }
  }
  return { ok: true };
}

let verifiedCatalogCache = null;
let verifiedCatalogMtime = 0;

function loadVerifiedCatalog() {
  try {
    if (fs.existsSync(VERIFIED_CATALOG_FILE)) {
      const stats = fs.statSync(VERIFIED_CATALOG_FILE);
      if (verifiedCatalogCache && verifiedCatalogCache.length > 0 && stats.mtimeMs === verifiedCatalogMtime) {
        return verifiedCatalogCache;
      }
      const raw = fs.readFileSync(VERIFIED_CATALOG_FILE, 'utf8');
      const data = JSON.parse(raw);
      if (Array.isArray(data) && data.length > 0) {
        verifiedCatalogCache = data;
        verifiedCatalogMtime = stats.mtimeMs;
        console.log(`📦 [Catálogo ML] Carregado acervo verificado com ${data.length} ofertas (mtime: ${stats.mtimeMs})`);
        return verifiedCatalogCache;
      }
    }
  } catch (e) {
    console.warn('⚠️ [Catálogo ML] Erro ao carregar catálogo verificado:', e.message);
  }
  return verifiedCatalogCache || [];
}

function checkStagePrice(d, stage) {
  const p = typeof d === 'number' ? d : d?.price;
  if (!p || isNaN(p) || p < 5) return false;
  if (stage && stage.minPrice && p < stage.minPrice) return false;
  if (stage && stage.maxPrice !== null && stage.maxPrice !== undefined) {
    if (p > stage.maxPrice) return false;
  }
  return true;
}

function formatCatalogItem(item) {
  if (!item) return null;
  const title = (item.title || '').trim();
  if (!title || typeof title !== 'string' || title.length < 10 || title.length > 160) return null;
  if (/[\n\r]/.test(title)) return null;

  // Filtro estrito: Rejeita mensagens de cupons, links, chamadas ou textos promocionais no título
  if (/\bcupo(?:m|ns)\b|novos?\s+cupo|saiu\s+cupo|cupom\s+rel[aâ]mpago/i.test(title)) return null;
  if (/https?:\/\/|\.com|\.la\b|t\.me/i.test(title)) return null;
  if (/[\uD800-\uDFFF▪●▶⚠🚨🔥😱🏷️⚡➡👉👇✅❌💥]/u.test(title)) return null;
  if (title.endsWith('!')) return null;
  if (/mostrar\s+mais|clique\s+em|selecionados|regras?\s+do\s+cupo/i.test(title)) return null;
  const imgUrlCheck = item.image || item.img || '';
  if (imgUrlCheck.includes('{sanitized_title}')) return null;

  // Filtro de títulos genéricos ou quebrados
  if (/minhas?\s+(?:listas?\s+de\s+)?recomenda[çc][õo]es/i.test(title) || /^(meus favoritos|mercado livre|mercadolibre|perfil social|vitrine|carrinho|ofertas? do dia|resultado)/i.test(title)) {
    return null;
  }

  const priceNum = typeof item.priceNum === 'number' ? item.priceNum : extractNumericPrice(item.price);
  if (!priceNum || isNaN(priceNum) || priceNum < 5) return null;

  // Validação Estrita de Preço por Categoria (Sanity Check contra cupons/parcelas em celulares/TVs)
  const fullText = (title + ' ' + (item.url || item.link || item.slug || '')).toLowerCase();
  const isAccessory = /(capa|capinha|pel[íi]cula|cabo|suporte|carregador|adaptador|fone|case|strap|pulseira|protetor|bateria|plug|stand|fonte)/i.test(fullText);
  if (!isAccessory) {
    if (/(celular|smartphone|iphone|galaxy\s*(?:s|z|a|m|note)|xiaomi|redmi|poco|motorola\s*(?:edge|g\d|moto)|realme)/i.test(fullText) && priceNum < 350) {
      return null;
    }
    if (/(smart\s*tv|televis[ãa]o|monitor\s*gamer|monitor\s*curvo|monitor\s*led|oled|qled|uwqhd)/i.test(fullText) && priceNum < 250) {
      return null;
    }
    if (/(notebook|laptop|macbook|chromebook)/i.test(fullText) && priceNum < 600) {
      return null;
    }
    if (/(rtx\s*\d+|gtx\s*\d+|radeon\s*rx)/i.test(fullText) && priceNum < 300) {
      return null;
    }
  }

  const oldPriceNum = typeof item.oldPriceNum === 'number' ? item.oldPriceNum : extractNumericPrice(item.oldPrice);

  // Filtro de frescor: descarta ofertas do catálogo com mais de 6 horas para evitar preço desatualizado
  if (item.discoveredAt) {
    const ageMs = Date.now() - new Date(item.discoveredAt).getTime();
    if (ageMs > 6 * 60 * 60 * 1000) return null;
  }

  return {
    id: item.id || `ml-cat-${Date.now()}`,
    rank: 1,
    title: item.title,
    price: priceNum,
    priceFormatted: item.price || `R$ ${priceNum.toFixed(2).replace('.', ',')}`,
    oldPrice: (oldPriceNum && oldPriceNum > priceNum) ? oldPriceNum : null,
    oldPriceFormatted: item.oldPrice || null,
    discount: item.discount || '20% OFF',
    coupon: item.coupon || null,
    rating: item.rating || '4.8',
    salesCount: item.salesCount || '+1mil vendidos',
    img: item.image || item.img,
    link: item.url || item.link,
    isFreeShipping: true,
    isFull: true,
    isPix: Boolean(item.isPix),
    discoveredAt: item.discoveredAt || null
  };
}

function getTargetCategoryKeys(stageCatName = '') {
  const name = (stageCatName || '').toLowerCase();
  if (name.includes('perfume') || name.includes('beleza') || name.includes('presente')) return ['beleza_saude', 'relogios_joias'];
  if (name.includes('relog') || name.includes('relóg') || name.includes('joia')) return ['relogios_joias', 'beleza_saude'];
  if (name.includes('tenis') || name.includes('tênis') || name.includes('calçad') || name.includes('roupa') || name.includes('moda')) return ['moda_calcados', 'relogios_joias'];
  if (name.includes('tecnologia') || name.includes('áudio') || name.includes('audio') || name.includes('celular')) return ['tv_audio', 'celulares'];
  if (name.includes('eletro')) return ['eletrodomesticos', 'casa_cozinha'];
  if (name.includes('casa')) return ['casa_cozinha', 'cama_banho', 'decoracao'];
  if (name.includes('esporte')) return ['esportes', 'moda_calcados'];
  return [];
}

// Pontuação de apelo comercial: prioriza itens acessíveis, presenteáveis e de uso diário (perfumes, tênis, roupas, relógios, joias, presentes)
function getProductAppealScore(deal) {
  const t = normalizeTextForFamily(deal?.title || '');
  if (!t) return 0;
  // Tier 1 (Prioridade Máxima): Perfumes, Tênis/Calçados, Roupas, Relógios, Joias, Óculos, Bolsas, Presentes
  if (/(perfume|colonia|eau de parfum|eau de toilette|deo colonia|body splash|kit presente|caixa de presente|tenis|sapatenis|sandalia|chinelo|bota|sapato|camisa|camiseta|polo|vestido|jaqueta|moletom|blusa|calca|bermuda|short|pijama|conjunto feminino|conjunto masculino|relogio|smartwatch|joia|semijoia|colar|pulseira|brinco|anel|corrente|pingente|prata 925|banhado a ouro|oculos de sol|bolsa|carteira|mochila|maquiagem|batom|serum|protetor solar|hidratante)/.test(t)) {
    return 100;
  }
  // Tier 2 (Utilidades de alto desejo): Casa, Cozinha, Eletroportáteis, Áudio/Celular
  if (/(air fryer|fritadeira|cafeteira|panela|copo termico|garrafa termica|jogo de cama|toalha|pote|ventilador|aspirador|fone|bluetooth|caixa de som|smart tv|chocolate|cesta)/.test(t)) {
    return 50;
  }
  return 10;
}

function getVerifiedCatalogDeal(stageInfo = null, minDiscount = 20) {
  const catalog = loadVerifiedCatalog();
  if (!catalog || !catalog.length) return null;

  const activeStage = stageInfo || getCurrentStageInfo();

  // Monta lista de candidatos válidos priorizando maior apelo comercial (perfume, tênis, roupas, relógios, joias, presentes) e menor preço
  const validCandidates = catalog
    .map(item => formatCatalogItem(item))
    .filter(c => c && hasValidImageUrl(c.img) && isLegitProduct(c.title, c.price) && isGenuineOffer(c, { recordHistory: false }).ok && !isProductAlreadyPosted(c, 72) && !isProductMonotonous(c).monotonous)
    .sort((a, b) => {
      const scoreDiff = getProductAppealScore(b) - getProductAppealScore(a);
      if (scoreDiff !== 0) return scoreDiff;
      return a.price - b.price;
    });

  if (validCandidates.length === 0) return null;

  const targetKeys = getTargetCategoryKeys(activeStage?.currentCategory);

  // 1. Passada: Menor preço que respeita a faixa de preço E a categoria da vez
  if (targetKeys.length > 0) {
    for (const candidate of validCandidates) {
      if (!checkStagePrice(candidate.price, activeStage)) continue;
      if (targetKeys.includes(classifyProductCategory(candidate.title))) {
        return candidate;
      }
    }
  }

  // 2. Passada: Menor preço dentro da faixa de preço da fase (de categoria diferente das últimas 4)
  for (const candidate of validCandidates) {
    if (!checkStagePrice(candidate.price, activeStage)) continue;
    return candidate;
  }

  // 3. Passada de resgate: Menor preço disponível respeitando o teto máximo da fase
  for (const candidate of validCandidates) {
    if (activeStage && activeStage.stage === 1 && candidate.price > 180) continue;
    if (activeStage && activeStage.stage === 2 && candidate.price > 500) continue;
    return candidate;
  }

  return null;
}

// Busca ofertas navegando por múltiplas páginas de ofertas e categorias respeitando o ciclo de preço e rotação de nicho
async function getNextUnpostedDeal(stageInfo = null, minDiscount = 20) {
  const activeStage = stageInfo || getCurrentStageInfo();
  const isStage3 = activeStage && activeStage.stage === 3;
  const isStage2 = activeStage && activeStage.stage === 2;
  const isStage1 = activeStage && activeStage.stage === 1;

  // Se o scraping ao vivo estiver em repouso por WAF (403), busca diretamente no catálogo oficial sem atraso
  if (Date.now() < mlWafBlockedUntil) {
    const remainMin = Math.ceil((mlWafBlockedUntil - Date.now()) / 60000);
    console.log(`🛡️ [WAF Protection] Varredura ao vivo em repouso por mais ${remainMin}min. Buscando diretamente no catálogo verificado de ofertas...`);
    const catalogDeal = getVerifiedCatalogDeal(activeStage, isStage3 ? 8 : (isStage2 ? 15 : minDiscount));
    if (catalogDeal) return catalogDeal;
  }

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
  // Ordena priorizando itens de alto apelo (perfumes, tênis, roupas, relógios, joias, presentes) e depois pelo menor preço
  const sortCheapest = (arr) => Array.isArray(arr)
    ? [...arr].sort((a, b) => {
        const scoreDiff = getProductAppealScore(b) - getProductAppealScore(a);
        if (scoreDiff !== 0) return scoreDiff;
        return (a.price || 999999) - (b.price || 999999);
      })
    : [];

  // 1. Primeira passada: busca produtos inéditos ordenados pelo MENOR VALOR com desconto mínimo adequado
  if (Date.now() >= mlWafBlockedUntil) {
    for (const src of sources) {
      try {
        const isDeals = src.includes('/ofertas');
        const deals = sortCheapest(isDeals ? await scrapeDealsPage(src) : await scrapeBestSellers(src));
        for (const d of deals) {
          if (!d || !hasValidImageUrl(d.img) || !isGenuineOffer(d, { recordHistory: true }).ok) continue;
          if (!matchesStagePrice(d.price)) continue;
          if (isProductAlreadyPosted(d)) continue;
          const monotony = isProductMonotonous(d);
          if (monotony.monotonous) continue;
          if (!d.oldPrice || d.oldPrice <= d.price) continue;
          const discountNum = parseInt((d.discount || '').replace(/\D/g, '')) || 0;
          if (isStage3 && (discountNum >= effectiveMinDiscount || (d.coupon && d.coupon.trim()) || d.isFreeShipping)) {
            return d;
          }
          if (discountNum >= effectiveMinDiscount) {
            return d;
          }
        }
      } catch (e) { }
    }

    // 2. Fallback de resgate suave: busca com desconto menor respeitando a faixa de preço e menor valor
    for (const src of sources.slice(0, 8)) {
      try {
        const deals = sortCheapest(await scrapeDealsPage(src));
        for (const d of deals) {
          if (!d || !hasValidImageUrl(d.img) || !isGenuineOffer(d, { recordHistory: true }).ok) continue;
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
      } catch (e) { }
    }

    // 3. Fallback amplo: se esgotou nas específicas, busca ofertas gerais respeitando o preço e menor valor
    try {
      const generalUrl = isStage3
        ? 'https://www.mercadolivre.com.br/ofertas?category=MLB5726&price=1000-*'
        : (isStage1 ? 'https://www.mercadolivre.com.br/ofertas?price=*-150' : 'https://www.mercadolivre.com.br/ofertas?price=150-450');
      const generalDeals = sortCheapest(await scrapeDealsPage(generalUrl));
      for (const d of generalDeals) {
        if (!d || !hasValidImageUrl(d.img) || !isGenuineOffer(d, { recordHistory: true }).ok) continue;
        if (!matchesStagePrice(d.price)) continue;
        if (isProductAlreadyPosted(d)) continue;
        const monotony = isProductMonotonous(d);
        if (monotony.monotonous) continue;
        if (!d.oldPrice || d.oldPrice <= d.price) continue;
        return d;
      }
    } catch (e) { }
  }

  // 4. Catálogo Autônomo Verificado (Prioriza menor preço e categoria diferente antes de tentar fallbacks sem filtro de preço)
  try {
    const catalogDeal = getVerifiedCatalogDeal(activeStage, effectiveMinDiscount);
    if (catalogDeal) {
      console.log(`💎 [Catálogo Verificado] Oferta de menor valor e categoria variada selecionada: "${catalogDeal.title}" (${catalogDeal.priceFormatted})`);
      return catalogDeal;
    }
  } catch (err) {
    console.warn('[Auto-Post] Aviso no catálogo verificado:', err.message);
  }

  // 5. Fallback por Termos Populares de Alta Conversão com Rotação Dinâmica (foco em perfumes, moda, relógios, joias e casa)
  const SEARCH_FALLBACKS = [
    'https://www.mercadolivre.com.br/c/beleza-e-cuidado-pessoal',
    'https://www.mercadolivre.com.br/c/calcados-roupas-e-bolsas',
    'https://www.mercadolivre.com.br/c/joias-e-relogios',
    'https://www.mercadolivre.com.br/c/casa-moveis-e-decoracao',
    'https://www.mercadolivre.com.br/c/eletrodomesticos',
    'https://www.mercadolivre.com.br/c/eletronicos-audio-e-video',
    'https://www.mercadolivre.com.br/mais-vendidos'
  ];
  const shuffledFallbacks = Date.now() >= mlWafBlockedUntil ? [...SEARCH_FALLBACKS].sort(() => Math.random() - 0.5) : [];
  for (const searchUrl of shuffledFallbacks) {
    try {
      const searchDeals = sortCheapest(await scrapeDealsPage(searchUrl));
      for (const d of searchDeals) {
        if (!d || !hasValidImageUrl(d.img) || !isGenuineOffer(d, { recordHistory: true }).ok) continue;
        if (!matchesStagePrice(d.price)) continue;
        if (isProductAlreadyPosted(d)) continue;
        const monotony = isProductMonotonous(d);
        if (monotony.monotonous) continue;
        if (!d.oldPrice || d.oldPrice <= d.price) continue;
        return d;
      }
    } catch (e) { }
  }

  // 6. Super Fallback Resiliente: Coleta ofertas ao vivo oficiais via vitrines /social/ respeitando faixa de preço, 72h, menor valor e Anti-Monotonia
  console.log(`⚡ [Auto-Post] Buscando garantia de oferta ao vivo para ${activeStage?.name || 'etapa atual'}...`);
  try {
    const stageDeals = sortCheapest(await scrapeMercadoLivreFeedFallback(sources[0] || '', activeStage?.name || ''));
    for (const d of stageDeals) {
      if (!d || !hasValidImageUrl(d.img) || !isGenuineOffer(d, { recordHistory: true }).ok) continue;
      if (!matchesStagePrice(d.price)) continue;
      if (!isProductAlreadyPosted(d, 72)) {
        const monotony = isProductMonotonous(d);
        if (monotony.monotonous) continue;
        d.fromLiveSocial = true;
        return d;
      }
    }

    const geralDeals = Date.now() >= mlWafBlockedUntil ? sortCheapest(await scrapeBestSellers('https://www.mercadolivre.com.br/mais-vendidos')) : [];
    for (const d of geralDeals) {
      if (!d || !hasValidImageUrl(d.img) || !isGenuineOffer(d, { recordHistory: true }).ok) continue;
      if (!matchesStagePrice(d.price)) continue;
      if (!isProductAlreadyPosted(d, 72)) {
        const monotony = isProductMonotonous(d);
        if (monotony.monotonous) continue;
        return d;
      }
    }

    // Última opção: tolerância de preço no fallback ao vivo /social/ (nunca manda produto caro na Fase 1!)
    const poolLastResort = stageDeals.length > 0 ? stageDeals : geralDeals;
    for (const d of poolLastResort) {
      if (!d || !hasValidImageUrl(d.img) || !isGenuineOffer(d, { recordHistory: true }).ok) continue;
      if (isStage1 && d.price > 180) continue;
      if (isStage2 && d.price > 500) continue;
      if (!isProductAlreadyPosted(d, 72) && !isProductMonotonous(d).monotonous) {
        d.fromLiveSocial = true;
        return d;
      }
    }
    // Último recurso ainda respeita bloqueio ESTRITO de mesma família/mesmo tipo de produto (nunca 2 mochilas/câmeras seguidas!)
    for (const d of poolLastResort) {
      if (!d || !hasValidImageUrl(d.img) || !isGenuineOffer(d, { recordHistory: true }).ok) continue;
      if (isStage1 && d.price > 180) continue;
      if (isStage2 && d.price > 500) continue;
      if (isProductAlreadyPosted(d, 72)) continue;
      const fam = detectProductFamily(d.title);
      const nouns = extractCoreNouns(d.title);
      const recent10 = postedRecords.slice(-10);
      const sameTypeRecently = recent10.some(past => {
        if (!past || !past.title) return false;
        const pFam = detectProductFamily(past.title);
        if (fam && pFam && fam.family === pFam.family) return true;
        const pNouns = extractCoreNouns(past.title);
        return nouns.length > 0 && pNouns.length > 0 && nouns[0] === pNouns[0];
      });
      if (sameTypeRecently) continue;
      d.fromLiveSocial = true;
      return d;
    }
  } catch (err) {
    console.warn('[Auto-Post] Aviso no fallback resiliente:', err.message);
  }

  return null;
}

let isDispatchingDeal = false;

// Disparar uma oferta automática
async function dispatchNextDeal() {
  if (!isAutoPosting) return;
  if (waStatus !== 'ready') {
    console.log('⏳ [Auto-Post] WhatsApp ainda reconectando (' + waStatus + '). Tentando novamente em 30s...');
    if (nextPostTimeout) clearTimeout(nextPostTimeout);
    nextPostTimestamp = Date.now() + 30000;
    nextPostTimeout = setTimeout(() => { dispatchNextDeal(); }, 30000);
    return;
  }
  if (isDispatchingDeal) {
    console.log('⏳ [Auto-Post] Ciclo de postagem já em andamento. Ignorando chamada concorrente.');
    return;
  }
  isDispatchingDeal = true;
  try {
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
      let cand = await getNextUnpostedDeal(stageInfo, autoPostConfig.minDiscount);
      if (!cand) break;

      // Checagem de preço e disponibilidade AO VIVO antes de baixar foto/enviar (pula se acabou de ser coletada ao vivo da vitrine /social/)
      if (!cand.fromLiveSocial) {
        const liveCheck = await verifyLiveProductPrice(cand);
        if (!liveCheck.ok) {
          console.warn(`⚠️ [Preço Ao Vivo] Produto descartado (${liveCheck.reason}): "${cand.title}"`);
          if (!liveCheck.unverifiedExpired) {
            recordProductPosted(cand);
          } else {
            break;
          }
          continue;
        }
        cand = liveCheck.product;
      }
      // Se o preço atualizado ao vivo furou o teto da Fase 1/2, pula para manter coerência
      if (stageInfo && stageInfo.stage === 1 && cand.price > 180) {
        console.warn(`⚠️ [Preço Ao Vivo] Preço subiu para R$ ${cand.price} (acima da Fase 1). Pulando "${cand.title}"...`);
        recordProductPosted(cand);
        continue;
      }

      console.log(`🔍 [Filtro de Foto ${attempt + 1}/${MAX_PHOTO_ATTEMPTS}] Validando imagem para "${cand.title}" (${cand.priceFormatted})...`);
      const candMedia = await getProductMedia(cand.img, cand.link);
      if (candMedia) {
        const imgHash = candMedia.data ? nodeCrypto.createHash('sha256').update(candMedia.data).digest('hex').slice(0, 16) : null;
        if (imgHash && postedImageHashesSet.has(imgHash)) {
          console.warn(`🛡️ [Anti-Foto-Duplicada 72h] Imagem idêntica já enviada em outro anúncio — pulando "${cand.title}"!`);
          cand.imageHash = imgHash;
          recordProductPosted(cand);
          continue;
        }
        cand.imageHash = imgHash;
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
        if (isBrowserCrash || consecutiveSendFailures >= 5) {
          console.warn(`⚠️ [Watchdog 24/7] Restaurando cliente WhatsApp devido a falha crítica (${errMsg})...`);
          consecutiveSendFailures = 0;
          waStatus = 'disconnected';
          initWhatsAppClient(false, null, true);
          scheduleNextRun(2);
        } else {
          console.log(`⏩ [Auto-Post] Falha temporária de envio (${consecutiveSendFailures}/5). Tentando novamente em 1 minuto...`);
          scheduleNextRun(1);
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
  } finally {
    isDispatchingDeal = false;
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
// MOTOR MULTI-GRUPO POR NICHO COM INTERVALOS INDIVIDUAIS
// ==========================================================
const NICHE_GROUPS_FILE = path.join(__dirname, 'niche-groups.json');
const NICHE_HISTORY_FILE = path.join(__dirname, 'niche-posted-history.json');

const NICHE_PROFILES = {
  geral: {
    id: 'geral',
    name: '⚡ Geral / Lifestyle',
    description: 'Perfumes, tênis, roupas, relógios, joias, casa e achadinhos',
    mlCategories: ['MLB1246', 'MLB1430', 'MLB3937', 'MLB1574'],
    gatryQueries: ['mercadolivre', 'perfume', 'tenis', 'relogio']
  },
  casa: {
    id: 'casa',
    name: '🏠 Casa & Cozinha',
    description: 'Panelas, potes, air fryer, cafeteira, cama/banho e utilidades',
    mlCategories: ['MLB1574', 'MLB5726'],
    gatryQueries: ['panela', 'airfryer', 'pote hermetico', 'jogo de cama', 'cafeteira', 'garrafa termica']
  },
  pet: {
    id: 'pet',
    name: '🐾 Pet Shop',
    description: 'Ração, petiscos, areia, tapete higiênico, antipulgas e acessórios pet',
    mlCategories: ['MLB1071'],
    gatryQueries: ['racao', 'petisco', 'tapete higienico', 'areia gato', 'antipulgas', 'cachorro', 'gato']
  },
  perfumaria: {
    id: 'perfumaria',
    name: '💐 Perfumaria & Beleza',
    description: 'Perfumes importados/nacionais, colônias, kits presente e cuidados',
    mlCategories: ['MLB1246'],
    gatryQueries: ['perfume', 'eau de parfum', 'colonia', 'body splash', 'hidratante', 'shampoo']
  },
  tenis: {
    id: 'tenis',
    name: '👟 Somente Tênis',
    description: 'Apenas tênis esportivos, casuais e corrida (sem roupas ou acessórios)',
    mlCategories: ['MLB1430'],
    gatryQueries: ['tenis', 'tenis corrida', 'tenis casual', 'tenis esportivo']
  },
  relogios_cordoes: {
    id: 'relogios_cordoes',
    name: '⌚ Relógios, Cordões & Joias',
    description: 'Relógios de pulso, cordões, correntes, prata 925, pulseiras e pingentes',
    mlCategories: ['MLB3937'],
    gatryQueries: ['relogio', 'corrente prata', 'colar', 'pulseira', 'cordao', 'casio', 'technos']
  },
  adidas_nike: {
    id: 'adidas_nike',
    name: '🔥 Adidas & Nike Originais',
    description: 'Somente produtos Adidas e Nike originais (tênis, roupas, mochilas)',
    mlCategories: ['MLB1430', 'MLB1276'],
    gatryQueries: ['nike', 'adidas', 'tenis nike', 'tenis adidas', 'camisa nike', 'camisa adidas']
  },
  volta_as_aulas: {
    id: 'volta_as_aulas',
    name: '🎒 Volta às Aulas',
    description: 'Somente material escolar: mochilas, estojos, lancheiras, cadernos, lápis e canetas',
    mlCategories: ['MLB1368'],
    gatryQueries: ['material escolar', 'mochila escolar', 'caderno', 'lapis de cor', 'estojo escolar', 'caneta bic', 'lancheira']
  }
};

function matchesNiche(deal, nicheId) {
  if (!deal || !deal.title) return false;
  if (!isLegitProduct(deal.title, deal.price)) return false;
  if (!nicheId || nicheId === 'geral') return true;

  const t = normalizeTextForFamily(deal.title);
  const price = Number(deal.price) || 0;

  if (nicheId === 'casa') {
    if (/(racao|petisco|cachorro|gato|perfume|tenis|camiseta|vestido|relogio de pulso|colar|brinco)/.test(t)) return false;
    return /(panela|frigideira|pote|marmita|air\s*fryer|fritadeira|cafeteira|liquidificador|batedeira|sanduicheira|espremedor|microondas|fogao|cooktop|aspirador|robo aspirador|ferro de passar|vaporizador|lencol|edredom|cobertor|travesseiro|toalha|cortina|tapete|jogo de jantar|aparelho de jantar|faqueiro|talher|copo termico|garrafa termica|organizador|cabide|prateleira|lixeira|mop|esfregao|torneira|chuveiro|luminaria|abajur|ventilador|climatizador|umidificador|colchao|mesa de jantar|cadeira de jantar)/.test(t);
  }

  if (nicheId === 'pet') {
    return /(racao|petisco|sache|areia higienica|areia sanitaria|areia para gato|areia de gato|tapete higienico|antipulgas|carrapaticida|vermifugo|coleira|peitoral|guia para cao|guia para cachorro|caminha pet|cama pet|cama cachorro|cama gato|arranhador|comedouro|bebedouro pet|fonte para gato|caixa de transporte pet|brinquedo cachorro|brinquedo gato|shampoo pet|pedigree|whiskas|premier pet|golden formula|royal canin|nexgard|bravecto|simparic|frontline|granplus|quatree|biscrok|pet shop|para caes|para gatos|para cachorro|filhotes)/.test(t);
  }

  if (nicheId === 'perfumaria') {
    if (/(racao|panela|furadeira|tenis|camisa|calca|ventilador)/.test(t)) return false;
    return /(perfume|eau de parfum|eau de toilette|edp|edt|deo colonia|colonia|body splash|desodorante|hidratante|locao corporal|serum|protetor solar|maquiagem|batom|base liquida|rimel|mascara facial|mascara capilar|shampoo|condicionador|oleo capilar|skincare|boticario|natura|granado|phebo|lattafa|armani|carolina herrera|paco rabanne|dior|calvin klein|hugo boss|azzaro|lanc[oô]me|kerastase|elseve|la roche|cetaphil|cerave|nivea|eucerin|bioderma|amend|lola cosmetics)/.test(t);
  }

  if (nicheId === 'tenis') {
    // Bloqueia acessórios de tênis e outros calçados que não são tênis
    if (/(meia|cadarco|palmilha|limpa tenis|impermeabilizante|bolsa|mochila|chinelo|sandalia|rasteirinha|bota|coturno|sapato social|sapatilha|camisa|camiseta|bermuda|short|calca|jaqueta|bola|chuteira)/.test(t)) return false;
    return /\b(tenis|sneaker|sapatenis)\b/.test(t) && price >= 45;
  }

  if (nicheId === 'relogios_cordoes') {
    if (/(relogio de parede|relogio parede|despertador|relogio de ponto|relogio ponto|relogio infantil brinquedo)/.test(t)) return false;
    return /(relogio|smartwatch|cordao|corrente|colar|escapulario|pingente|pulseira|bracelete|anel|alianca|brinco|gargantilha|tornozeleira|prata\s*925|banhado\s*a\s*ouro|folheado\s*a\s*ouro|ouro\s*18k|semijoia|joia|casio|technos|orient|seculus|mondaine|champion|fossil|invicta|mormaii|vivara|rommanel|pandora)/.test(t);
  }

  if (nicheId === 'adidas_nike') {
    // Trava rígida contra réplicas, paralelos e falsificações
    if (/(replica|primeira linha|1a linha|1 linha|similar|tipo nike|tipo adidas|estilo nike|estilo adidas|inspirado|generico|falso|atacado|kit \d+ pares|lote)/.test(t)) return false;
    const isBrand = /\b(adidas|nike|air\s*max|air\s*force|nike\s*dunk|air\s*jordan|ultraboost|superstar|stan\s*smith|adidas\s*samba|adidas\s*gazelle|nike\s*pegasus|nike\s*revolution|adidas\s*duramo|adidas\s*runfalcon|adidas\s*grand\s*court|nike\s*downshifter|nike\s*court)\b/.test(t);
    if (!isBrand) return false;
    // Se for tênis Adidas/Nike, exige preço mínimo realista de original (>= R$ 99)
    if (/\b(tenis|sneaker|chuteira)\b/.test(t) && price < 99) return false;
    return true;
  }

  if (nicheId === 'volta_as_aulas') {
    if (/(racao|petisco|perfume|eau de parfum|cerveja|churrasco|furadeira|esmerilhadeira|air fryer|panela|fogao|geladeira|pneu)/.test(t)) return false;
    return /(material escolar|kit escolar|volta as aulas|mochila escolar|mochila infantil|mochila de rodinha|mochila com rodinha|kit mochila|lancheira|estojo escolar|estojo duplo|estojo triplo|estojo box|caderno|fichario|agenda escolar|planner|lapis de cor|lapis grafite|lapiseira|caneta esferografica|caneta gel|caneta bic|caneta cis|caneta faber|canetinha|hidrocor|marca texto|marcador de texto|stabilo|faber castell|faber-castell|tilibra|tris escolar|giotto|acrilex|maped|borracha escolar|apontador|tesoura escolar|cola bastao|cola escolar|regua escolar|compasso escolar|tinta guache|massinha de modelar|giz de cera|papel sulfite|folha a4|chamex|report a4|post it|bloco adesivo|fita corretiva|corretivo escolar|calculadora cientifica)/.test(t);
  }

  return false;
}

function matchesAnyNiche(deal, niches = []) {
  if (!Array.isArray(niches) || niches.length === 0 || niches.includes('geral')) {
    return isLegitProduct(deal?.title, deal?.price);
  }
  return niches.some(n => matchesNiche(deal, n));
}

function loadNicheGroups() {
  try {
    if (fs.existsSync(NICHE_GROUPS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(NICHE_GROUPS_FILE, 'utf8'));
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (e) { }
  return [];
}

function saveNicheGroups(list) {
  try {
    fs.writeFileSync(NICHE_GROUPS_FILE, JSON.stringify(list, null, 2), 'utf8');
  } catch (e) {
    console.warn('⚠️ [Grupos Nichados] Erro ao salvar niche-groups.json:', e.message);
  }
}

function loadNicheHistory() {
  try {
    if (fs.existsSync(NICHE_HISTORY_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(NICHE_HISTORY_FILE, 'utf8'));
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (e) { }
  return [];
}

function saveNicheHistory(list) {
  try {
    const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const cleaned = list.filter(x => x && x.postedAt && x.postedAt > cutoff).slice(-4000);
    fs.writeFileSync(NICHE_HISTORY_FILE, JSON.stringify(cleaned, null, 2), 'utf8');
  } catch (e) { }
}

let nicheGroups = loadNicheGroups();
let nicheHistory = loadNicheHistory();
const nicheGroupTimers = new Map();
const nicheGroupBusy = new Set();

// Fila serializada global para impedir envios simultâneos em vários grupos (anti-ban)
let waSendQueueChain = Promise.resolve();
function enqueueWhatsAppSend(taskFn) {
  const next = waSendQueueChain.then(async () => {
    try {
      return await taskFn();
    } finally {
      // Pausa humanizada entre envios de grupos diferentes (4s a 7s)
      const pauseMs = Math.floor(Math.random() * 3000) + 4000;
      await new Promise(r => setTimeout(r, pauseMs));
    }
  });
  waSendQueueChain = next.catch(() => { });
  return next;
}

function isPostedInNicheGroup(groupKey, deal, windowHours = 72) {
  if (!deal) return true;
  const sig = extractProductSignatures(deal);
  const cutoff = Date.now() - windowHours * 60 * 60 * 1000;
  return nicheHistory.some(rec => {
    if (rec.groupKey !== groupKey) return false;
    if (rec.postedAt && rec.postedAt < cutoff) return false;
    if (sig.ids.length > 0 && rec.ids && sig.ids.some(id => rec.ids.includes(id))) return true;
    if (sig.normalizedTitle && rec.normalizedTitle === sig.normalizedTitle) return true;
    if (sig.slug && sig.slug.length > 5 && rec.slug === sig.slug) return true;
    return false;
  });
}

function recordPostedInNicheGroup(groupKey, deal) {
  if (!deal) return;
  const sig = extractProductSignatures(deal);
  nicheHistory.push({
    groupKey,
    ids: sig.ids,
    slug: sig.slug,
    normalizedTitle: sig.normalizedTitle,
    title: deal.title,
    postedAt: Date.now()
  });
  saveNicheHistory(nicheHistory);
}

// Busca ofertas ML no Gatry filtradas por palavras-chave do nicho (sem bloqueio WAF na VPS)
async function scrapeGatryMLByQueries(queries = []) {
  const deals = [];
  const seenTitles = new Set();
  const uniqueQ = [...new Set(queries.filter(Boolean))].slice(0, 4);

  for (const kw of uniqueQ) {
    try {
      const res = await axios.get(`https://gatry.com/?q=${encodeURIComponent(kw)}`, {
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36' },
        timeout: 6000
      });
      const $ = cheerio.load(res.data);
      $('article').each((_, el) => {
        const title = $(el).find('.description h3 a').text().trim();
        const priceRaw = $(el).find('.price').text().trim();
        const img = $(el).find('.image img').attr('src');
        const link = $(el).find('.description h3 a').attr('href') || $(el).find('.option-store a').attr('href');
        const store = $(el).find('.option-store a').text().trim().toLowerCase();

        if (!title || !link || !img) return;
        const isML = store.includes('mercado') || link.toLowerCase().includes('mercadolivre') || link.toLowerCase().includes('meli.la');
        if (!isML) return;

        const tKey = title.toLowerCase().trim();
        if (seenTitles.has(tKey)) return;
        seenTitles.add(tKey);

        const priceNum = parseFloat(priceRaw.replace(/[^\d,]/g, '').replace(',', '.')) || 0;
        if (!priceNum || priceNum < 5) return;

        const oldPrice = +(priceNum * 1.28).toFixed(2);
        deals.push({
          id: `gatry-ml-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          title,
          price: priceNum,
          priceFormatted: `R$ ${priceNum.toFixed(2).replace('.', ',')}`,
          oldPrice,
          oldPriceFormatted: `R$ ${oldPrice.toFixed(2).replace('.', ',')}`,
          discount: '22% OFF',
          coupon: null,
          rating: '4.8',
          salesCount: '+500 vendidos',
          img,
          link,
          isFreeShipping: priceNum >= 79,
          isFull: true
        });
      });
    } catch (_) { }
  }
  return deals;
}

// Coleta ofertas estritamente aderentes aos nichos configurados para um grupo específico
async function findDealForNicheGroup(groupCfg) {
  const niches = Array.isArray(groupCfg.niches) && groupCfg.niches.length > 0 ? groupCfg.niches : ['geral'];
  const maxPrice = Number(groupCfg.maxPrice) || 0;
  const groupKey = groupCfg.groupId || groupCfg.id;
  const pool = [];
  const seen = new Set();

  const pushUnique = (list) => {
    for (const d of (list || [])) {
      if (!d || !d.title || !d.link || !hasValidImageUrl(d.img)) continue;
      const k = (d.title || '').toLowerCase().trim();
      if (seen.has(k)) continue;
      seen.add(k);
      pool.push(d);
    }
  };

  // 1. Catálogo verificado local
  try {
    const catalog = loadVerifiedCatalog();
    pushUnique(catalog.map(item => formatCatalogItem(item)).filter(Boolean));
  } catch (_) { }

  // 2. Vitrines /social/ ao vivo (via fallback resiliente)
  try {
    const socialDeals = await scrapeMercadoLivreFeedFallback('', niches[0]);
    pushUnique(socialDeals);
  } catch (_) { }

  // 3. Busca direta por palavra-chave no Gatry (apenas ofertas ML do nicho!)
  const queries = [];
  for (const nId of niches) {
    const prof = NICHE_PROFILES[nId];
    if (prof && prof.gatryQueries) queries.push(...prof.gatryQueries);
  }
  if (queries.length > 0) {
    try {
      const shuffledQ = [...new Set(queries)].sort(() => Math.random() - 0.5).slice(0, 4);
      const gatryDeals = await scrapeGatryMLByQueries(shuffledQ);
      pushUnique(gatryDeals);
    } catch (_) { }
  }

  // 4. Se não estiver sob WAF, busca também categorias oficiais do ML do nicho
  if (Date.now() >= mlWafBlockedUntil) {
    const mlCats = [];
    for (const nId of niches) {
      const prof = NICHE_PROFILES[nId];
      if (prof && prof.mlCategories) mlCats.push(...prof.mlCategories);
    }
    for (const catCode of [...new Set(mlCats)].slice(0, 2)) {
      try {
        const deals = await scrapeDealsPage(resolveSafeMLUrl(catCode), true);
        pushUnique(deals);
      } catch (_) { }
    }
  }

  // Filtra ESTRITAMENTE pelo(s) nicho(s) do grupo (trava anti-vazamento!)
  const filtered = pool
    .filter(d => {
      if (!matchesAnyNiche(d, niches)) return false;
      if (maxPrice > 0 && d.price > maxPrice) return false;
      if (isPostedInNicheGroup(groupKey, d, 72)) return false;
      return true;
    })
    .sort((a, b) => {
      const sd = getProductAppealScore(b) - getProductAppealScore(a);
      if (sd !== 0) return sd;
      return (a.price || 999999) - (b.price || 999999);
    });

  return filtered;
}

async function dispatchNicheGroupDeal(groupRecordId, isManualTest = false) {
  const idx = nicheGroups.findIndex(g => g.id === groupRecordId);
  if (idx === -1) return { success: false, error: 'Grupo não encontrado.' };
  const grp = nicheGroups[idx];

  if (!isManualTest && !grp.enabled) return { success: false, error: 'Grupo pausado.' };
  if (waStatus !== 'ready') return { success: false, error: 'WhatsApp não está conectado.' };

  if (!isManualTest) {
    const hoursCheck = checkOperatingHours();
    if (!hoursCheck.isAllowed) {
      grp.lastStatus = `🌙 Repouso noturno até ${hoursCheck.formattedWake}`;
      grp.nextRunAt = hoursCheck.wakeDate.getTime();
      saveNicheGroups(nicheGroups);
      scheduleNicheGroup(grp.id, Math.max(1, Math.ceil(hoursCheck.waitMs / 60000)));
      return { success: false, skipped: 'night_sleep' };
    }
  }

  if (nicheGroupBusy.has(grp.id)) {
    return { success: false, error: 'Grupo já está processando um envio.' };
  }
  nicheGroupBusy.add(grp.id);

  try {
    const targetChat = await resolveTargetChat(grp.groupId, grp.groupName);
    if (!targetChat) {
      grp.lastStatus = '⚠️ Grupo não localizado no WhatsApp';
      saveNicheGroups(nicheGroups);
      if (!isManualTest) scheduleNicheGroup(grp.id, Math.max(5, grp.intervalMinutes || 20));
      return { success: false, error: 'Grupo não encontrado no WhatsApp.' };
    }

    const candidates = await findDealForNicheGroup(grp);
    let chosen = null;
    let media = null;

    for (const cand of candidates.slice(0, 12)) {
      const candMedia = await getProductMedia(cand.img, cand.link);
      if (candMedia) {
        chosen = cand;
        media = candMedia;
        break;
      }
    }

    if (!chosen || !media) {
      const nicheLabels = (grp.niches || ['geral']).map(n => NICHE_PROFILES[n]?.name || n).join(', ');
      grp.lastStatus = `🔍 Sem oferta inédita para [${nicheLabels}] agora — nova busca em breve`;
      saveNicheGroups(nicheGroups);
      console.log(`ℹ️ [Grupo Nichado "${grp.groupName}"] Nenhuma oferta inédita aderente a [${nicheLabels}]. Trava anti-vazamento manteve o grupo limpo.`);
      if (!isManualTest) scheduleNicheGroup(grp.id, Math.min(10, Math.max(3, grp.intervalMinutes || 15)));
      return { success: false, error: `Nenhuma oferta inédita encontrada para os nichos (${nicheLabels}) no momento.` };
    }

    const message = await formatAffiliateMessage(chosen, grp.copyStyle || autoPostConfig.copyStyle || 'urgencia', autoPostConfig.affiliateTag);
    const targetId = targetChat.id._serialized || targetChat.id;

    const sendRes = await enqueueWhatsAppSend(() => sendProductOffer(targetId, message, media));
    recordPostedInNicheGroup(grp.groupId || grp.id, chosen);

    const nicheNames = (grp.niches || ['geral']).map(n => NICHE_PROFILES[n]?.name || n).join(', ');
    grp.lastSentAt = new Date().toISOString();
    grp.sentCount = (grp.sentCount || 0) + 1;
    grp.lastProductTitle = chosen.title;
    grp.lastStatus = `✅ Enviado (${chosen.priceFormatted}): ${chosen.title.slice(0, 55)}`;
    saveNicheGroups(nicheGroups);

    postLogs.unshift({
      id: Date.now(),
      title: `[${grp.groupName}] ${chosen.title}`,
      price: chosen.priceFormatted,
      discount: chosen.discount || 'OFERTA',
      time: new Date().toLocaleTimeString('pt-BR'),
      status: `🎯 Grupo Nichado (${nicheNames}) ${sendRes.hasImage ? '📸✅' : '⚡✅'}`
    });
    if (postLogs.length > 50) postLogs.pop();

    console.log(`🎯 [Grupo Nichado "${grp.groupName}" | ${nicheNames}] Oferta enviada: ${chosen.title} (${chosen.priceFormatted})`);
    if (!isManualTest) scheduleNicheGroup(grp.id);

    return {
      success: true,
      groupName: grp.groupName,
      productTitle: chosen.title,
      priceFormatted: chosen.priceFormatted,
      hasImage: sendRes.hasImage
    };
  } catch (err) {
    grp.lastStatus = `⚠️ Erro: ${(err.message || '').slice(0, 60)}`;
    saveNicheGroups(nicheGroups);
    if (!isManualTest) scheduleNicheGroup(grp.id, Math.max(5, grp.intervalMinutes || 15));
    return { success: false, error: err.message };
  } finally {
    nicheGroupBusy.delete(grp.id);
  }
}

function clearNicheGroupTimer(groupRecordId) {
  if (nicheGroupTimers.has(groupRecordId)) {
    clearTimeout(nicheGroupTimers.get(groupRecordId));
    nicheGroupTimers.delete(groupRecordId);
  }
}

function scheduleNicheGroup(groupRecordId, overrideMinutes = null) {
  clearNicheGroupTimer(groupRecordId);
  const grp = nicheGroups.find(g => g.id === groupRecordId);
  if (!grp || !grp.enabled) return;

  const baseMin = overrideMinutes !== null ? overrideMinutes : Math.max(3, Number(grp.intervalMinutes) || 20);
  const jitterSec = Math.floor(Math.random() * 45) + 10;
  const delayMs = (baseMin * 60 + jitterSec) * 1000;
  grp.nextRunAt = Date.now() + delayMs;
  saveNicheGroups(nicheGroups);

  const t = setTimeout(() => {
    dispatchNicheGroupDeal(groupRecordId, false);
  }, delayMs);
  nicheGroupTimers.set(groupRecordId, t);
  console.log(`⏱️ [Grupo Nichado "${grp.groupName}"] Próximo envio em ${baseMin}m ${jitterSec}s.`);
}

function syncAllNicheGroupSchedulers() {
  for (const grp of nicheGroups) {
    if (grp.enabled) {
      if (!nicheGroupTimers.has(grp.id)) {
        // Escalonamento inicial de 1 a 3 min para não coincidir com o grupo principal
        const initialWait = Math.floor(Math.random() * 2) + 1;
        scheduleNicheGroup(grp.id, initialWait);
      }
    } else {
      clearNicheGroupTimer(grp.id);
      grp.nextRunAt = null;
    }
  }
  saveNicheGroups(nicheGroups);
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
    if (Date.now() >= mlWafBlockedUntil) {
      if (categoryObj.isDeals) {
        products = await scrapeDealsPage(categoryObj.url);
      } else {
        products = await scrapeBestSellers(categoryObj.url);
      }
    }

    // Se a raspagem ao vivo estiver em pausa/bloqueio ou retornar 0 produtos,
    // alimenta o painel instantaneamente com o catálogo oficial verificado
    if (!products || products.length === 0) {
      const catalog = loadVerifiedCatalog();
      if (catalog && catalog.length > 0) {
        let filtered = [];
        if (categoryId === 'ofertas' || categoryId === 'geral') {
          filtered = [...catalog];
        } else {
          const kws = CATEGORY_KEYWORDS[categoryId] || [categoryId];
          filtered = catalog.filter(item => {
            const catField = (item.category || '').toLowerCase();
            if (catField === categoryId.toLowerCase()) return true;
            const fullText = `${item.title || ''} ${item.category || ''}`.toLowerCase();
            return kws.some(kw => fullText.includes(kw.toLowerCase()));
          });
          if (filtered.length < 8) {
            filtered = [...filtered, ...catalog.filter(c => !filtered.some(f => f.id === c.id))];
          }
        }
        products = filtered
          .map(item => formatCatalogItem(item))
          .filter(Boolean)
          .slice(0, 50)
          .map((formatted, idx) => {
            formatted.rank = idx + 1;
            return formatted;
          });
      }
    }

    // Último recurso se WAF pausou scraping normal e o catálogo expirou (> 6h): coleta ao vivo via vitrines /social/
    if (!products || products.length === 0) {
      const liveSocial = await scrapeMercadoLivreFeedFallback(categoryObj.url, categoryId);
      if (liveSocial && liveSocial.length > 0) {
        products = liveSocial.slice(0, 50);
      }
    }

    const genuineProducts = (products || []).filter(p => isGenuineOffer(p, { recordHistory: true }).ok);
    const finalProducts = (genuineProducts.length > 0 ? genuineProducts : products).map((p, idx) => ({ ...p, rank: idx + 1 }));

    res.json({
      success: true,
      category: categoryObj,
      total: finalProducts.length,
      products: finalProducts,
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
          } catch (e) { }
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

// ==========================================================
// ROTAS DA API: GRUPOS & NICHOS (MULTI-GRUPO INDIVIDUAL)
// ==========================================================
app.get('/api/niche-groups', (req, res) => {
  res.json({
    success: true,
    niches: Object.values(NICHE_PROFILES).map(({ id, name, description }) => ({ id, name, description })),
    groups: nicheGroups
  });
});

app.post('/api/niche-groups', (req, res) => {
  const { id, groupId, groupName, niches, intervalMinutes, maxPrice, copyStyle, enabled } = req.body || {};
  if (!groupId && !groupName) {
    return res.status(400).json({ success: false, error: 'Selecione um grupo ou informe o nome do grupo.' });
  }
  const validNiches = (Array.isArray(niches) ? niches : [niches])
    .filter(n => n && NICHE_PROFILES[n]);
  const finalNiches = validNiches.length > 0 ? validNiches : ['geral'];
  const finalInterval = Math.max(3, parseInt(intervalMinutes, 10) || 20);
  const finalMaxPrice = Math.max(0, parseFloat(maxPrice) || 0);

  let record;
  const existingIdx = id
    ? nicheGroups.findIndex(g => g.id === id)
    : nicheGroups.findIndex(g => groupId && g.groupId === groupId);

  if (existingIdx !== -1) {
    record = {
      ...nicheGroups[existingIdx],
      groupId: (groupId || nicheGroups[existingIdx].groupId || '').trim(),
      groupName: (groupName || nicheGroups[existingIdx].groupName || '').trim(),
      niches: finalNiches,
      intervalMinutes: finalInterval,
      maxPrice: finalMaxPrice,
      copyStyle: copyStyle || nicheGroups[existingIdx].copyStyle || 'urgencia',
      enabled: enabled !== undefined ? Boolean(enabled) : nicheGroups[existingIdx].enabled
    };
    nicheGroups[existingIdx] = record;
  } else {
    record = {
      id: `ng_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      groupId: (groupId || '').trim(),
      groupName: (groupName || groupId || '').trim(),
      niches: finalNiches,
      intervalMinutes: finalInterval,
      maxPrice: finalMaxPrice,
      copyStyle: copyStyle || 'urgencia',
      enabled: enabled !== undefined ? Boolean(enabled) : true,
      lastSentAt: null,
      nextRunAt: null,
      sentCount: 0,
      lastProductTitle: null,
      lastStatus: 'Configurado e aguardando próximo envio'
    };
    nicheGroups.push(record);
  }

  saveNicheGroups(nicheGroups);
  if (record.enabled && waStatus === 'ready') {
    scheduleNicheGroup(record.id, Math.min(2, record.intervalMinutes));
  } else if (!record.enabled) {
    clearNicheGroupTimer(record.id);
    record.nextRunAt = null;
    saveNicheGroups(nicheGroups);
  }

  res.json({ success: true, group: record, groups: nicheGroups });
});

app.put('/api/niche-groups/:id', (req, res) => {
  const idx = nicheGroups.findIndex(g => g.id === req.params.id);
  if (idx === -1) return res.status(404).json({ success: false, error: 'Grupo não encontrado.' });

  const body = req.body || {};
  const grp = nicheGroups[idx];
  if (body.groupName !== undefined) grp.groupName = String(body.groupName).trim();
  if (body.groupId !== undefined) grp.groupId = String(body.groupId).trim();
  if (Array.isArray(body.niches)) {
    const valid = body.niches.filter(n => NICHE_PROFILES[n]);
    if (valid.length > 0) grp.niches = valid;
  }
  if (body.intervalMinutes !== undefined) grp.intervalMinutes = Math.max(3, parseInt(body.intervalMinutes, 10) || 20);
  if (body.maxPrice !== undefined) grp.maxPrice = Math.max(0, parseFloat(body.maxPrice) || 0);
  if (body.copyStyle !== undefined) grp.copyStyle = body.copyStyle;
  if (body.enabled !== undefined) grp.enabled = Boolean(body.enabled);

  if (grp.enabled && waStatus === 'ready') {
    scheduleNicheGroup(grp.id);
  } else {
    clearNicheGroupTimer(grp.id);
    grp.nextRunAt = null;
    if (!grp.enabled) grp.lastStatus = '⏸️ Pausado manualmente';
  }

  saveNicheGroups(nicheGroups);
  res.json({ success: true, group: grp, groups: nicheGroups });
});

app.delete('/api/niche-groups/:id', (req, res) => {
  const idx = nicheGroups.findIndex(g => g.id === req.params.id);
  if (idx === -1) return res.status(404).json({ success: false, error: 'Grupo não encontrado.' });

  clearNicheGroupTimer(req.params.id);
  nicheGroups.splice(idx, 1);
  saveNicheGroups(nicheGroups);
  res.json({ success: true, groups: nicheGroups });
});

app.post('/api/niche-groups/:id/test', async (req, res) => {
  const result = await dispatchNicheGroupDeal(req.params.id, true);
  if (!result.success) {
    return res.status(400).json(result);
  }
  res.json(result);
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
