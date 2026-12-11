const EMAIL = /^[^\s<>,;:"\\@]+@[A-Za-z0-9][A-Za-z0-9.-]*\.[A-Za-z]{2,63}$/;

export function smtpSettings(env) {
  const host = (env.AUREUS_ALERT_SMTP_HOST || '').trim();
  const user = (env.AUREUS_ALERT_SMTP_USER || '').trim();
  const pass = env.AUREUS_ALERT_SMTP_PASS || '';
  const to = (env.AUREUS_ALERT_TO || '').trim();
  const port = Number(env.AUREUS_ALERT_SMTP_PORT || 587);
  if (!host && !user && !pass && !to) return null;
  if (!/^[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$/.test(host)
    || !Number.isInteger(port) || port < 1 || port > 65535 || !pass || pass.length > 1024
    || /[\x00-\x1f\x7f]/.test(pass) || ![user,to].every(value=>value.length<=254 && EMAIL.test(value))) {
    throw Error('SMTP settings are incomplete or invalid. Check the local .env file.');
  }
  return {host,port,user,pass,to};
}

export async function createAlertMailer(settings) {
  const {default:nodemailer} = await import('nodemailer');
  const transport = nodemailer.createTransport({
    host:settings.host,
    port:settings.port,
    secure:settings.port===465,
    requireTLS:settings.port!==465,
    tls:{minVersion:'TLSv1.2',rejectUnauthorized:true},
    auth:{user:settings.user,pass:settings.pass},
    connectionTimeout:8000,
    greetingTimeout:8000,
    socketTimeout:15_000,
    disableFileAccess:true,
    disableUrlAccess:true
  });
  async function deliver(subject,text) {
    const result = await transport.sendMail({from:{name:'AUREUS APEX',address:settings.user},to:settings.to,subject,text});
    if (!result.accepted?.length) throw Error('The SMTP server did not accept the message.');
  }
  return {
    verify:()=>transport.verify(),
    test:()=>deliver('AUREUS APEX 郵件提醒測試','這是你手動要求的郵件通道測試。'),
    async send(alert) {
      const percent = '+'+alert.change.toFixed(4)+'%';
      await deliver('AUREUS APEX · '+alert.symbol+' '+percent, [
        alert.symbol+' 正常盤漲幅 '+percent+'，超過你設定的 '+alert.threshold+'%。',
        '觀察價 '+alert.price+' '+(alert.currency || ''),
        '參考價（前一正常盤收市） '+alert.referencePrice+' '+(alert.currency || ''),
        '交易日（美東） '+alert.tradingDate,
        '報價時間（UTC） '+alert.quoteTime,
        '基準時間（UTC） '+alert.referenceTime,
        '來源 '+(alert.source || '—')+' · '+alert.freshness
      ].join('\n'));
    }
  };
}
