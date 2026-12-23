// javax.microedition.sensor (JSR-256): one sensor, the accelerometer.
// Values are in m/s² as on touch-screen Nokias: x > 0 when the left edge is down, y > 0 when the phone
// stands upright, z > 0 when it lies on its back. They come from host.tilt() -> [x, y, z].
import { JObject } from './jvm.js';

const MAX = 19.62; // ±2 g
const TYPE_DOUBLE = 1;

export function installSensor(vm, host) {
  const se = 'javax/microedition/sensor/', io = 'javax/microedition/io/', S = 'Ljava/lang/String;';
  const L = (n) => 'L' + se + n + ';';
  const INFO = 'emulator/Accelerometer', CHANNEL = 'emulator/AccelerometerChannel', CONN = 'emulator/AccelerometerConnection', DATA = 'emulator/AccelerometerData';
  const URL = 'sensor:acceleration;contextType=user;model=emulator';
  const defs = {};
  const iface = (name, ...ext) => { defs[se + name] = { interface: true, interfaces: ext }; };
  iface('SensorConnection', io + 'Connection');
  for (const n of ['Data', 'DataListener', 'SensorInfo', 'ChannelInfo', 'Channel', 'Condition', 'ConditionListener', 'SensorListener']) iface(n);
  const make = (name) => new JObject(vm.loadClass(name));
  const once = (f) => { let o = null; return () => o || (o = f()); };
  const array = (cls, items) => { const a = vm.newArray('L' + cls + ';', items.length); items.forEach((x, i) => { a[i] = x; }); return a; };

  defs[se + 'MeasurementRange'] = { methods: {
    '<init>(DDD)V': (t, s, lo, hi, res) => { s.$r = [lo, hi, res]; },
    'getSmallestValue()D': (t, s) => s.$r[0], 'getLargestValue()D': (t, s) => s.$r[1], 'getResolution()D': (t, s) => s.$r[2],
  } };
  const range = once(() => { const r = make(se + 'MeasurementRange'); r.$r = [-MAX, MAX, 0.01]; return r; });
  const channels = once(() => ['axis_x', 'axis_y', 'axis_z'].map((n) => { const c = make(CHANNEL); c.$n = n; return c; }));
  defs[CHANNEL] = { interfaces: [se + 'ChannelInfo'], methods: {
    ['getName()' + S]: (t, s) => s.$n, 'getDataType()I': () => TYPE_DOUBLE, 'getScale()I': () => 0, 'getAccuracy()F': () => 0.01,
    ['getMeasurementRanges()[' + L('MeasurementRange')]: () => array(se + 'MeasurementRange', [range()]),
    ['getUnit()Ljavax/microedition/sensor/Unit;']: () => null,
  } };

  const info = once(() => make(INFO));
  defs[INFO] = { interfaces: [se + 'SensorInfo'], methods: {
    ['getUrl()' + S]: () => URL, ['getQuantity()' + S]: () => 'acceleration', ['getContextType()' + S]: () => 'user', ['getModel()' + S]: () => 'emulator', ['getDescription()' + S]: () => 'accelerometer',
    'getConnectionType()I': () => 1, 'getMaxBufferSize()I': () => 256, 'isAvailable()Z': () => true, 'isAvailabilityPushSupported()Z': () => false, 'isConditionPushSupported()Z': () => false,
    ['getChannelInfos()[' + L('ChannelInfo')]: () => array(se + 'ChannelInfo', channels()),
    ['getPropertyNames()[' + S]: () => vm.newArray(S, 0), [`getProperty(${S})Ljava/lang/Object;`]: () => null,
  } };

  const quantity = (t, q, context) => array(se + 'SensorInfo', (q === null || q === 'acceleration') && (context === null || context === 'user') ? [info()] : []);
  defs[se + 'SensorManager'] = { methods: {
    [`static findSensors(${S}${S})[${L('SensorInfo')}`]: quantity,
    [`static findSensors(${S})[${L('SensorInfo')}`]: (t, url) => array(se + 'SensorInfo', url && url.startsWith('sensor:acceleration') ? [info()] : []),
    [`static addSensorListener(${L('SensorListener')}${S})V`]: () => {}, [`static addSensorListener(${L('SensorListener')}${L('SensorInfo')})V`]: () => {}, [`static removeSensorListener(${L('SensorListener')})V`]: () => {},
  } };

  // Data of one channel: the last n measurements, oldest first
  defs[DATA] = { interfaces: [se + 'Data'], methods: {
    ['getChannelInfo()' + L('ChannelInfo')]: (t, s) => channels()[s.$axis],
    'getDoubleValues()[D': (t, s) => { const a = vm.newArray('D', s.$v.length); s.$v.forEach((v, i) => { a[i] = v; }); return a; },
    // older games ask for whole numbers whatever the type is: 1/100 m/s²
    'getIntValues()[I': (t, s) => { const a = vm.newArray('I', s.$v.length); s.$v.forEach((v, i) => { a[i] = Math.round(v * 100); }); return a; },
    'getObjectValues()[Ljava/lang/Object;': () => vm.newArray('Ljava/lang/Object;', 0),
    'getTimestamp(I)J': (t, s) => BigInt(s.$time), 'getUncertainty(I)F': () => 0, 'isValid(I)Z': () => true,
  } };
  const measure = (n) => {
    const now = host.tilt(), time = Date.now();
    return array(se + 'Data', now.map((v, axis) => {
      const d = make(DATA);
      d.$axis = axis; d.$time = time;
      d.$v = new Array(n).fill(Math.max(-MAX, Math.min(MAX, v)));
      return d;
    }));
  };

  const open = new Set();
  const stop = (c) => { if (c.$timer) { clearInterval(c.$timer); c.$timer = null; } };
  const listen = (t, c, listener, size) => {
    if (listener === null) throw vm.throwNew('java/lang/NullPointerException');
    if (!c.$open) throw vm.throwNew('java/lang/IllegalStateException');
    stop(c);
    const n = Math.max(1, Math.min(256, size | 0));
    const m = vm.findVirtual(listener.cls, `dataReceived(${L('SensorConnection')}[${L('Data')}Z)V`);
    if (!m) return;
    let thread = null;
    c.$timer = setInterval(() => {
      if (vm.stopped) { stop(c); return; }
      if (vm.paused || (thread && thread.state !== 'dead')) return; // the game is still busy with the last values
      thread = vm.newThread('sensor');
      vm.startThread(thread, m, [listener, c, measure(n), 0]);
    }, Math.max(40, Math.min(100, n * 20)));
  };
  const close = (t, c) => { stop(c); c.$open = false; open.delete(c); };
  defs[CONN] = { interfaces: [se + 'SensorConnection'], methods: {
    'close()V': close, 'getState()I': (t, c) => (!c.$open ? 4 : c.$timer ? 2 : 1), ['getSensorInfo()' + L('SensorInfo')]: info,
    [`getChannel(${L('ChannelInfo')})${L('Channel')}`]: () => null, 'getErrorCodes()[I': () => vm.newArray('I', 0), ['getErrorText(I)' + S]: () => '',
    [`getData(I)[${L('Data')}`]: (t, c, n) => measure(Math.max(1, n)), [`getData(IJZZZ)[${L('Data')}`]: (t, c, n) => measure(Math.max(1, n)),
    [`setDataListener(${L('DataListener')}I)V`]: listen, [`setDataListener(${L('DataListener')}IJZZZ)V`]: listen,
    'removeDataListener()V': (t, c) => stop(c),
  } };
  vm.defineClasses(defs);

  return {
    connect(url) {
      if (!/^sensor:acceleration/i.test(url)) return null;
      const c = make(CONN);
      c.$open = true;
      open.add(c);
      host.useTilt();
      return c;
    },
    destroy() { for (const c of open) stop(c); open.clear(); },
  };
}
