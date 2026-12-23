// Короткий список распространённых рекламных и следящих доменов.
// Это базовая защита, а не замена полноценным фильтрам вроде EasyList.
const HOSTS = new Set(`doubleclick.net googlesyndication.com googleadservices.com google-analytics.com
googletagmanager.com googletagservices.com adservice.google.com 2mdn.net scorecardresearch.com quantserve.com
quantcount.com hotjar.com mouseflow.com fullstory.com criteo.com criteo.net taboola.com outbrain.com adnxs.com
rubiconproject.com pubmatic.com openx.net casalemedia.com moatads.com amazon-adsystem.com adsrvr.org bidswitch.net
smartadserver.com adform.net adroll.com mathtag.com rlcdn.com demdex.net everesttech.net krxd.net bluekai.com
chartbeat.com chartbeat.net mixpanel.com segment.io amplitude.com connect.facebook.net bat.bing.com clarity.ms
mc.yandex.ru mc.yandex.com an.yandex.ru top-fwz1.mail.ru counter.yadro.ru tns-counter.ru adfox.ru adriver.ru
analytics.tiktok.com ads-twitter.com static.ads-twitter.com sharethis.com addthis.com popads.net propellerads.com
mgid.com yieldmo.com sharethrough.com 3lift.com indexww.com lijit.com sovrn.com zedo.com teads.tv`.split(/\s+/));

const site = (host) => host.split('.').slice(-2).join('.');

function blocked(url, pageUrl) {
  let host, page;
  try { host = new URL(url).hostname; page = new URL(pageUrl).hostname; } catch { return false; }
  if (site(host) === site(page)) return false;
  for (let h = host; h.includes('.'); h = h.slice(h.indexOf('.') + 1)) if (HOSTS.has(h)) return true;
  return false;
}

module.exports = { blocked };
