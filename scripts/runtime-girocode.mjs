import QRCode from 'qrcode';

export const renderGiroCode=payload=>QRCode.toDataURL(payload,{errorCorrectionLevel:'M',margin:4,width:240});
