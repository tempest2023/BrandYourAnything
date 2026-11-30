import type { Locale } from "@/lib/i18n";

const en = {
  fullSize: "Open full size", back: "Auction results", title: "Placement delivery", seller: "Seller", buyer: "Winning bidder", select: "Placement",
  bid: "Winning bid", paid: "Deposit paid", balance: "Remaining balance", unknown: "Unrecorded",
  terms: "Arrange the remaining payment directly. Confirming delivery does not charge a card.",
  artwork: "Final logo", proof: "Installation photo", receipt: "Delivery receipt",
  propose: "Choose final logo", replace: "Replace logo", approve: "Approve this logo", upload: "Add installation photo", receive: "Confirm receipt",
  buyerLogo: "Submit the logo you approve for this placement.", sellerLogo: "Waiting for the winning bidder to submit the final logo.",
  reviewing: "The buyer approved this version. Seller approval is next.", agreed: "Both parties approved the final logo.",
  waitingProof: "After logo approval, the seller adds a photo of the installed placement.", needPhoto: "Add a photo showing the approved logo in place.",
  waitingPhoto: "The seller will add a photo showing the approved logo in place.", reviewPhoto: "Review the installation photo before confirming delivery.",
  waitingReceipt: "Waiting for the winning bidder to confirm delivery.", received: "Receipt confirmed", files: "PNG, JPEG or WebP · Up to 3 MB",
  loading: "Loading delivery…", signIn: "Sign in", gate: "Sign in with the verified email used for the winning bid or the seller account. Sellers can also open this page in the browser holding their auction recovery code.",
  missing: "No closed winning placements are available with these credentials.", retry: "Refresh", unavailable: "Delivery could not be loaded. Try again.",
  stale: "This placement changed. Review the latest version before continuing.", invalid: "Choose a valid PNG, JPEG or WebP image.", tooLarge: "Choose a smaller image, up to 3 MB.",
  saved: "Changes saved.", manage: "Manage auctions", loadingImage: "Loading image…", complete: "Complete", inProgress: "In progress",
};
type Copy = typeof en;
const zh: Copy = {
  fullSize:"查看大图", back:"拍卖结果", title:"广告位交付", seller:"卖家", buyer:"中标方", select:"广告位", bid:"中标金额", paid:"已付订金", balance:"剩余金额", unknown:"无记录",
  terms:"请双方自行安排余款支付。确认交付不会触发扣款。", artwork:"最终标志", proof:"安装实拍图", receipt:"交付回执", propose:"选择最终标志", replace:"替换标志",
  approve:"批准此标志", upload:"添加安装实拍图", receive:"确认收到", buyerLogo:"提交你同意用于此位置的标志。", sellerLogo:"等待中标方提交最终标志。",
  reviewing:"中标方已确认此版本，等待卖家批准。", agreed:"双方已确认最终标志。", waitingProof:"标志确认后，卖家将上传安装实拍图。", needPhoto:"上传照片，展示已安装的标志。",
  waitingPhoto:"卖家将上传已安装标志的实拍图。", reviewPhoto:"请查看安装实拍图后确认收到。", waitingReceipt:"等待中标方确认收到。", received:"已确认收到",
  files:"PNG、JPEG 或 WebP · 最大 3 MB", loading:"正在加载交付信息…", signIn:"登录", gate:"请使用竞标时填写的已验证邮箱或卖家账号登录。卖家也可以在保存了拍卖恢复码的浏览器中打开本页。",
  missing:"当前身份没有可查看的已结束中标位置。", retry:"刷新", unavailable:"未能加载交付信息，请重试。", stale:"广告位信息已更新，请查看最新版本后继续。", invalid:"请选择有效的 PNG、JPEG 或 WebP 图片。",
  tooLarge:"请选择较小的图片，最大 3 MB。", saved:"更改已保存。", manage:"管理拍卖", loadingImage:"正在加载图片…", complete:"已完成", inProgress:"进行中",
};
const es: Copy = {
  fullSize:"Abrir en tamaño completo", back:"Resultados de la subasta", title:"Entrega del espacio", seller:"Vendedor", buyer:"Pujador ganador", select:"Espacio", bid:"Puja ganadora", paid:"Depósito pagado", balance:"Saldo restante", unknown:"Sin registrar",
  terms:"Acuerda el pago restante directamente. Confirmar la entrega no genera ningún cargo.", artwork:"Logotipo final", proof:"Foto de instalación", receipt:"Confirmación de entrega",
  propose:"Elegir logotipo final", replace:"Cambiar logotipo", approve:"Aprobar este logotipo", upload:"Añadir foto de instalación", receive:"Confirmar recepción",
  buyerLogo:"Envía el logotipo que apruebas para este espacio.", sellerLogo:"El pujador ganador debe enviar el logotipo final.", reviewing:"El comprador aprobó esta versión. Falta la aprobación del vendedor.",
  agreed:"Ambas partes aprobaron el logotipo final.", waitingProof:"Tras aprobar el logotipo, el vendedor añade una foto de la instalación.", needPhoto:"Añade una foto que muestre el logotipo instalado.",
  waitingPhoto:"El vendedor añadirá una foto del logotipo instalado.", reviewPhoto:"Revisa la foto de instalación antes de confirmar la entrega.", waitingReceipt:"Esperando la confirmación del pujador ganador.",
  received:"Recepción confirmada", files:"PNG, JPEG o WebP · Hasta 3 MB", loading:"Cargando la entrega…", signIn:"Iniciar sesión",
  gate:"Accede con el correo verificado de la puja ganadora o con la cuenta del vendedor. El vendedor también puede usar el navegador que guarda el código de recuperación de la subasta.",
  missing:"Estas credenciales no tienen espacios ganadores disponibles en una subasta cerrada.", retry:"Actualizar", unavailable:"No se pudo cargar la entrega. Inténtalo de nuevo.",
  stale:"El espacio ha cambiado. Revisa la última versión antes de continuar.", invalid:"Elige una imagen PNG, JPEG o WebP válida.", tooLarge:"Elige una imagen más pequeña, de hasta 3 MB.",
  saved:"Cambios guardados.", manage:"Gestionar subastas", loadingImage:"Cargando imagen…", complete:"Completada", inProgress:"En curso",
};
export const deliveryCopy: Record<Locale, Copy> = { en, zh, es };
