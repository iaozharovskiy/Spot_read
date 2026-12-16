'use strict';
// Redact pairing codes, capability tokens, bearer headers and API keys before logging or surfacing errors.
const PATTERNS=[
  [/\bsr_[A-Za-z0-9_-]{8,}\b/g,'sr_***'],
  [/\b(Bearer\s+)[A-Za-z0-9._~+/-]{8,}=*/gi,'$1sr_***'],
  [/\b(SPOTREAD_PAIRING=)[^\s'"`]+/g,'$1sr_***'],
  [/\bsk-(?:admin-)?[A-Za-z0-9_-]{16,}\b/g,'sr_***'],
  [/\btunnel_[A-Za-z0-9_-]{10,}\b/g,'sr_***'],
  [/(?<![A-Za-z0-9_/-])[A-Za-z0-9_-]{43}(?![A-Za-z0-9_-])/g,'sr_***']
];

function redact(input,extra=[]){
  if(input===null||input===undefined)return '';
  let text=typeof input==='string'?input:String(input);
  for(const secret of extra){
    if(typeof secret==='string'&&secret.length>=6)text=text.split(secret).join('sr_***');
  }
  for(const [re,rep] of PATTERNS)text=text.replace(re,rep);
  return text;
}

module.exports={redact};
