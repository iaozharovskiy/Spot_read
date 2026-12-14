import CoreGraphics
import Foundation
import ImageIO

func drawMark(_ c:CGContext, _ tray:Bool=false){
  if tray { c.setFillColor(gray:0,alpha:1) }
  else { c.setFillColor(red:239/255,green:80/255,blue:60/255,alpha:1) }
  func line(_ x:CGFloat,_ y:CGFloat){c.addLine(to:CGPoint(x:x,y:y))}
  func quad(_ a:CGFloat,_ b:CGFloat,_ x:CGFloat,_ y:CGFloat){
    c.addQuadCurve(to:CGPoint(x:x,y:y),control:CGPoint(x:a,y:b))
  }
  c.move(to:CGPoint(x:44,y:55))
  quad(20,53,0,28)
  c.addCurve(to:CGPoint(x:100,y:28),control1:CGPoint(x:30,y:-9.333),control2:CGPoint(x:70,y:-9.333))
  quad(80,53,56,55);line(54,48);quad(74,47,90.5,28)
  c.addCurve(to:CGPoint(x:9.5,y:28),control1:CGPoint(x:66,y:0),control2:CGPoint(x:34,y:0))
  quad(26,47,46,48);c.fillPath()
  c.addEllipse(in:CGRect(x:35,y:14,width:30,height:30))
  let r:CGFloat=tray ? 8 : 11
  c.addEllipse(in:CGRect(x:50-r,y:29-r,width:2*r,height:2*r));c.fillPath(using:.evenOdd)
  if !tray {c.setFillColor(red:246/255,green:239/255,blue:223/255,alpha:1)}
  c.move(to:CGPoint(x:50,y:42));line(24.5,tray ? 96:101)
  quad(50,tray ? 91:96,75.5,tray ? 96:101);c.fillPath()
  c.fillEllipse(in:CGRect(x:17.5,y:102,width:65,height:14))
}

func draw(_ n:Int, _ dest:String, tray:Bool=false){
  let c=CGContext(data:nil,width:n,height:n,bitsPerComponent:8,bytesPerRow:0,space:CGColorSpaceCreateDeviceRGB(),bitmapInfo:CGImageAlphaInfo.premultipliedLast.rawValue)!
  let scale=CGFloat(n)/36.0
  c.scaleBy(x:scale,y:scale)
  if !tray {
    c.setFillColor(red:36/255,green:34/255,blue:33/255,alpha:1)
    c.addPath(CGPath(roundedRect:CGRect(x:2,y:2,width:32,height:32),cornerWidth:7,cornerHeight:7,transform:nil))
    c.fillPath()
  }
  c.translateBy(x:tray ? 3 : 7.5,y:tray ? 35.4 : 30.18)
  let k:CGFloat = tray ? 0.30 : 0.21
  c.scaleBy(x:k,y:-k)
  drawMark(c,tray)
  let target=CGImageDestinationCreateWithURL(URL(fileURLWithPath:dest) as CFURL,"public.png" as CFString,1,nil)!
  CGImageDestinationAddImage(target,c.makeImage()!,nil)
  precondition(CGImageDestinationFinalize(target))
}
for n in [16,32,128,256,512]{
 draw(n,"SpotRead.iconset/icon_\(n)x\(n).png")
 draw(2*n,"SpotRead.iconset/icon_\(n)x\(n)@2x.png")
}
draw(18,"trayTemplate.png",tray:true)
draw(36,"trayTemplate@2x.png",tray:true)
