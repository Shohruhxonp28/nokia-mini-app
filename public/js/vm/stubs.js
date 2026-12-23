// Phone APIs that have no meaning here (network, SMS, Bluetooth, file system...).
// The classes exist so that games can load and use them, but every service answers "not available"
// with the exception the API defines. Without them games stop with NoClassDefFoundError.
import { JObject } from './jvm.js';

// connect(url): may answer a connection made elsewhere (the accelerometer)
export function installStubs(vm, connect) {
  const defs = {};
  const io = 'javax/microedition/io/', bt = 'javax/bluetooth/', ms = 'javax/wireless/messaging/', ch = 'javax/microedition/content/', nk = 'com/nokia/mid/ui/';
  const iface = (name, ...ext) => { defs[name] = { super: 'java/lang/Object', interface: true, interfaces: ext, methods: {} }; };
  const cls = (name, methods, sup = 'java/lang/Object') => { defs[name] = { super: sup, methods }; };
  const exc = (name, sup) => cls(name, {
    '<init>()V': (t, s) => { s.$trace = vm.captureTrace(t); },
    '<init>(Ljava/lang/String;)V': (t, s, m) => { s.f[vm.msgSlot] = m; s.$trace = vm.captureTrace(t); },
  }, sup);
  const fail = (name, msg) => () => { throw vm.throwNew(name, msg || 'not supported'); };
  const single = (name) => { let o = null; return () => o || (o = new JObject(vm.loadClass(name))); };
  const nop = () => {}, nil = () => null, no = () => false, zero = () => 0;

  // javax.microedition.io: Connector.open() always throws ConnectionNotFoundException
  iface(io + 'InputConnection', io + 'Connection'); iface(io + 'OutputConnection', io + 'Connection');
  iface(io + 'StreamConnection', io + 'InputConnection', io + 'OutputConnection'); iface(io + 'ContentConnection', io + 'StreamConnection');
  iface(io + 'HttpConnection', io + 'ContentConnection'); iface(io + 'HttpsConnection', io + 'HttpConnection');
  iface(io + 'StreamConnectionNotifier', io + 'Connection'); iface(io + 'SocketConnection', io + 'StreamConnection'); iface(io + 'ServerSocketConnection', io + 'StreamConnectionNotifier');
  iface(io + 'SecureConnection', io + 'SocketConnection'); iface(io + 'CommConnection', io + 'StreamConnection');
  iface(io + 'DatagramConnection', io + 'Connection'); iface(io + 'UDPDatagramConnection', io + 'DatagramConnection'); iface(io + 'Datagram', 'java/io/DataInput', 'java/io/DataOutput');
  iface(io + 'file/FileConnection', io + 'StreamConnection'); iface(io + 'file/FileSystemListener');
  const empty = () => { const e = new JObject(vm.loadClass('java/util/Vector')); e.f[vm.fieldSlot('java/util/Vector', 'elementData')] = vm.newArray('Ljava/lang/Object;', 1); return e; };
  const elements = () => { const v = vm.loadClass('java/util/Vector'); return vm.callLater(vm.findMethod(v, 'elements()Ljava/util/Enumeration;'), [empty()], v); };
  cls(io + 'file/FileSystemRegistry', { 'static listRoots()Ljava/util/Enumeration;': elements, 'static addFileSystemListener(Ljavax/microedition/io/file/FileSystemListener;)Z': no, 'static removeFileSystemListener(Ljavax/microedition/io/file/FileSystemListener;)Z': no });
  // There is no memory card: every file can be opened, and answers that it does not exist.
  const FC = 'emulator/NoFile', io1 = fail('java/io/IOException', 'no such file'), minus = () => -1n;
  defs[FC] = { super: 'java/lang/Object', interfaces: [io + 'file/FileConnection'], methods: {
    'close()V': nop, 'isOpen()Z': () => true, 'exists()Z': no, 'isDirectory()Z': no, 'isHidden()Z': no, 'canRead()Z': no, 'canWrite()Z': no,
    'openInputStream()Ljava/io/InputStream;': io1, 'openDataInputStream()Ljava/io/DataInputStream;': io1, 'openOutputStream()Ljava/io/OutputStream;': io1, 'openOutputStream(J)Ljava/io/OutputStream;': io1, 'openDataOutputStream()Ljava/io/DataOutputStream;': io1,
    'create()V': io1, 'mkdir()V': io1, 'delete()V': io1, 'truncate(J)V': io1, 'rename(Ljava/lang/String;)V': io1, 'setFileConnection(Ljava/lang/String;)V': io1, 'setHidden(Z)V': io1, 'setReadable(Z)V': io1, 'setWritable(Z)V': io1,
    'list()Ljava/util/Enumeration;': io1, 'list(Ljava/lang/String;Z)Ljava/util/Enumeration;': io1,
    'fileSize()J': minus, 'directorySize(Z)J': minus, 'totalSize()J': minus, 'availableSize()J': minus, 'usedSize()J': minus, 'lastModified()J': () => 0n,
    'getURL()Ljava/lang/String;': (t, s) => s.$url, 'getName()Ljava/lang/String;': (t, s) => s.$url.split('/').pop(), 'getPath()Ljava/lang/String;': (t, s) => s.$url.replace(/^file:\/\//, '').replace(/[^/]*$/, ''),
  } };
  const open = (t, url) => {
    if (url === null) throw vm.throwNew('java/lang/IllegalArgumentException');
    const c = connect(url);
    if (c) return c;
    if (!/^file:/i.test(url)) throw vm.throwNew(io + 'ConnectionNotFoundException', url);
    const f = new JObject(vm.loadClass(FC)); f.$url = url;
    return f;
  };
  vm.registerNatives({ [io + `Connector.open(Ljava/lang/String;)L${io}Connection;`]: open, [io + `Connector.open(Ljava/lang/String;I)L${io}Connection;`]: open, [io + `Connector.open(Ljava/lang/String;IZ)L${io}Connection;`]: open });
  iface('com/siemens/mp/io/file/FileConnection', io + 'StreamConnection');
  cls('com/siemens/mp/io/file/FileSystemRegistry', { 'static listRoots()Ljava/util/Enumeration;': elements });

  // SMS
  iface(ms + 'Message'); iface(ms + 'TextMessage', ms + 'Message'); iface(ms + 'BinaryMessage', ms + 'Message'); iface(ms + 'MultipartMessage', ms + 'Message');
  iface(ms + 'MessageListener'); iface(ms + 'MessageConnection', io + 'Connection');
  cls('com/samsung/util/SM', { '<init>()V': nop, '<init>(Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;)V': nop, 'setData(Ljava/lang/String;)V': nop, 'setDestAddress(Ljava/lang/String;)V': nop, 'setCallbackAddress(Ljava/lang/String;)V': nop });
  cls('com/samsung/util/SMS', { 'static isSupported()Z': no, 'static send(Lcom/samsung/util/SM;)V': fail('java/io/IOException', 'SMS') });

  // Bluetooth: getLocalDevice() says that Bluetooth is off
  exc(bt + 'BluetoothStateException', 'java/io/IOException'); exc(bt + 'ServiceRegistrationException', 'java/io/IOException');
  cls(bt + 'BluetoothConnectionException', { '<init>(I)V': nop, '<init>(ILjava/lang/String;)V': nop, 'getStatus()I': zero }, 'java/io/IOException');
  iface(bt + 'DiscoveryListener'); iface(bt + 'ServiceRecord'); iface(bt + 'L2CAPConnection', io + 'Connection'); iface(bt + 'L2CAPConnectionNotifier', io + 'Connection');
  cls(bt + 'LocalDevice', { 'static getLocalDevice()Ljavax/bluetooth/LocalDevice;': fail(bt + 'BluetoothStateException', 'Bluetooth is off'), 'static getProperty(Ljava/lang/String;)Ljava/lang/String;': nil, 'static isPowerOn()Z': no });
  cls(bt + 'DiscoveryAgent', {});
  cls(bt + 'RemoteDevice', { '<init>(Ljava/lang/String;)V': nop, 'getBluetoothAddress()Ljava/lang/String;': () => '000000000000', 'getFriendlyName(Z)Ljava/lang/String;': () => '' });
  cls(bt + 'DeviceClass', { '<init>(I)V': nop, 'getMajorDeviceClass()I': zero, 'getMinorDeviceClass()I': zero, 'getServiceClasses()I': zero });
  cls(bt + 'UUID', { '<init>(J)V': (t, s, v) => { s.$id = String(v); }, '<init>(Ljava/lang/String;Z)V': (t, s, v) => { s.$id = v; }, 'equals(Ljava/lang/Object;)Z': (t, s, o) => !!o && o.cls === s.cls && o.$id === s.$id, 'toString()Ljava/lang/String;': (t, s) => s.$id, 'hashCode()I': (t, s) => s.$id.length });
  cls(bt + 'DataElement', { '<init>(I)V': nop, '<init>(Z)V': nop, '<init>(IJ)V': (t, s, k, v) => { s.$k = k; s.$v = v; }, '<init>(ILjava/lang/Object;)V': (t, s, k, v) => { s.$k = k; s.$v = v; },
    'getDataType()I': (t, s) => s.$k | 0, 'getLong()J': (t, s) => typeof s.$v === 'bigint' ? s.$v : 0n, 'getValue()Ljava/lang/Object;': (t, s) => typeof s.$v === 'bigint' ? null : s.$v || null, 'addElement(Ljavax/bluetooth/DataElement;)V': nop });

  // Nokia touch extras: touches arrive through pointerPressed() and friends
  iface(nk + 'multipointtouch/MultipointTouchListener'); iface(nk + 'gestures/GestureListener'); iface(nk + 'gestures/GestureEvent');
  const MT = nk + 'multipointtouch/MultipointTouch', ml = `(L${MT}Listener;)V`;
  cls(MT, { [`static getInstance()L${MT};`]: single(MT), 'getState(I)I': zero, 'getX(I)I': zero, 'getY(I)I': zero, ['addMultipointTouchListener' + ml]: nop, ['removeMultipointTouchListener' + ml]: nop });
  const GZ = nk + 'gestures/GestureInteractiveZone', GM = nk + 'gestures/GestureRegistrationManager';
  cls(GZ, { '<init>(I)V': nop, '<init>(II)V': nop, 'setRectangle(IIII)V': nop });
  cls(GM, { [`static register(Ljava/lang/Object;L${GZ};)Z`]: no, [`static setListener(Ljava/lang/Object;L${nk}gestures/GestureListener;)V`]: nop, 'static unregisterAll(Ljava/lang/Object;)V': nop, [`static unregister(Ljava/lang/Object;L${GZ};)V`]: nop });

  // content handler API
  for (const n of ['ContentHandler', 'RequestListener', 'ResponseListener']) iface(ch + n);
  iface(ch + 'ContentHandlerServer', ch + 'ContentHandler');
  cls(ch + 'ContentHandlerException', { '<init>(Ljava/lang/String;I)V': (t, s, m) => { s.f[vm.msgSlot] = m; }, 'getErrorCode()I': zero }, 'java/lang/Exception');
  cls(ch + 'Invocation', { '<init>()V': nop, '<init>(Ljava/lang/String;)V': nop, '<init>(Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;ZLjava/lang/String;)V': nop, 'setArgs([Ljava/lang/String;)V': (t, s, a) => { s.$a = a; }, 'getArgs()[Ljava/lang/String;': (t, s) => s.$a || vm.newArray('Ljava/lang/String;', 0) });
  const RG = ch + 'Registry', S = 'Ljava/lang/String;';
  cls(RG, {
    [`static getRegistry(${S})L${RG};`]: single(RG), [`static getServer(${S})L${ch}ContentHandlerServer;`]: fail(ch + 'ContentHandlerException'),
    [`findHandler(L${ch}Invocation;)[L${ch}ContentHandler;`]: () => vm.newArray('L' + ch + 'ContentHandler;', 0), [`getResponse(Z)L${ch}Invocation;`]: nil, [`invoke(L${ch}Invocation;)Z`]: no,
    [`register(${S}[${S}[${S}[${S}[L${ch}ActionNameMap;${S}[${S})L${ch}ContentHandlerServer;`]: fail(ch + 'ContentHandlerException'), [`setListener(L${ch}ResponseListener;)V`]: nop, [`unregister(${S})Z`]: no,
  });

  // phone book, SVG, extra media controls
  const pim = 'javax/microedition/pim/';
  exc(pim + 'PIMException', 'java/lang/Exception'); exc(pim + 'UnsupportedFieldException', 'java/lang/RuntimeException');
  for (const n of ['PIMList', 'PIMItem']) iface(pim + n);
  iface(pim + 'Contact', pim + 'PIMItem'); iface(pim + 'ContactList', pim + 'PIMList');
  cls(pim + 'PIM', { [`static getInstance()L${pim}PIM;`]: single(pim + 'PIM'), [`openPIMList(II)L${pim}PIMList;`]: fail(pim + 'PIMException') });
  const m2 = 'javax/microedition/m2g/';
  iface(m2 + 'SVGEventListener'); iface(m2 + 'ExternalResourceHandler'); cls(m2 + 'ScalableImage', {});
  cls(m2 + 'SVGImage', { [`static createImage(Ljava/io/InputStream;L${m2}ExternalResourceHandler;)L${m2}ScalableImage;`]: fail('java/io/IOException', 'SVG') }, m2 + 'ScalableImage');
  const mc = 'javax/microedition/media/control/', ctl = 'javax/microedition/media/Control';
  iface(mc + 'GUIControl', ctl); iface(mc + 'VideoControl', mc + 'GUIControl');
  for (const n of ['MIDIControl', 'TempoControl', 'RateControl', 'PitchControl', 'RecordControl', 'MetaDataControl', 'StopTimeControl', 'FramePositioningControl']) iface(mc + n, ctl);

  vm.defineClasses(defs);
}
