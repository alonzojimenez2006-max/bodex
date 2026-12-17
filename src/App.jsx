import { useState, useEffect, useRef } from 'react';
import { BarcodeDetector } from 'barcode-detector/ponyfill';
import {
  LayoutDashboard,
  DollarSign,
  Package,
  ShoppingCart,
  Wallet,
  FileText,
  Trash2,
  LogOut,
  Menu,
  X,
  Building2,
  Plus,
  Minus,
  PackagePlus,
  Tag,
  Camera,
  Search,
  CreditCard,
  TrendingUp,
  TrendingDown,
  Banknote,
  Receipt,
  RotateCcw,
  Snowflake,
  Flame,
  Calendar,
  AlertTriangle,
  Store,
  HandCoins,
  User,
  Phone,
  CheckCircle2,
  Clock,
  History,
  Zap,
  ZoomIn
} from 'lucide-react';
import logoBlanco from './assets/logo-blanco.png';
import logoMorado from './assets/logo-morado.png';
import './index.css';

const METODOS_PAGO = [
  'Efectivo en Dólares',
  'Efectivo en Bolívares',
  'Pago Móvil',
  'Punto de Venta',
  'Zelle',
  'Binance',
  'Biopago'
];

const FORMATOS_ESCANER = [
  'ean_13',
  'ean_8',
  'upc_a',
  'upc_e',
  'code_128',
  'code_39',
  'qr_code'
];

// AudioContext compartido para que Safari en iPhone permita el pitido al escanear
let audioCtxGlobal = null;

const desbloquearAudio = () => {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!audioCtxGlobal) audioCtxGlobal = new AudioCtx();
    if (audioCtxGlobal.state === 'suspended') {
      audioCtxGlobal.resume().catch(() => {});
    }
  } catch (e) {}
};

const emitirBeep = (exito = true) => {
  try {
    if (!audioCtxGlobal || audioCtxGlobal.state !== 'running') return;
    const osc = audioCtxGlobal.createOscillator();
    const gain = audioCtxGlobal.createGain();
    osc.type = exito ? 'sine' : 'triangle';
    osc.frequency.value = exito ? 920 : 280;
    gain.gain.value = 0.08;
    osc.connect(gain);
    gain.connect(audioCtxGlobal.destination);
    const ahora = audioCtxGlobal.currentTime;
    osc.start(ahora);
    osc.stop(ahora + (exito ? 0.09 : 0.16));
  } catch (e) {}
};

function BarcodeScanner({
  titulo = 'Escanear código',
  permitirContinuo = false,
  inicialContinuo = false,
  feedback = null,
  onScan,
  onClose
}) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const trackRef = useRef(null);
  const onScanRef = useRef(onScan);
  const onCloseRef = useRef(onClose);
  const continuoRef = useRef(inicialContinuo);

  const [estado, setEstado] = useState('iniciando'); // 'iniciando' | 'activo' | 'ok' | 'error'
  const [mensajeError, setMensajeError] = useState('');
  const [ultimoCodigo, setUltimoCodigo] = useState('');
  const [modoContinuo, setModoContinuo] = useState(inicialContinuo);
  const [zoomInfo, setZoomInfo] = useState(null);
  const [zoomActual, setZoomActual] = useState(1);
  const [tieneLinterna, setTieneLinterna] = useState(false);
  const [linternaActiva, setLinternaActiva] = useState(false);

  useEffect(() => {
    onScanRef.current = onScan;
  }, [onScan]);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    continuoRef.current = modoContinuo;
  }, [modoContinuo]);

  useEffect(() => {
    let activo = true;
    let timerId = null;
    let ultimoTexto = '';
    let ultimaLecturaMs = 0;
    let bloqueadoHastaMs = 0;

    const detenerCamara = () => {
      if (timerId) {
        clearTimeout(timerId);
        timerId = null;
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => {
          try {
            t.stop();
          } catch (e) {}
        });
        streamRef.current = null;
      }
      trackRef.current = null;
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
    };

    const iniciar = async () => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        if (activo) {
          setEstado('error');
          setMensajeError('Tu navegador no permite acceso a cámara (requiere HTTPS).');
        }
        return;
      }

      try {
        // Inicia descarga/preparación del WASM en paralelo con la apertura de la cámara
        const detector = new BarcodeDetector({ formats: FORMATOS_ESCANER });
        const preloadWasm = BarcodeDetector.getSupportedFormats().catch(() => {});

        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 }
          }
        });

        await preloadWasm;

        if (!activo) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        const track = stream.getVideoTracks()[0];
        trackRef.current = track;

        // Leer capacidades opcionales (zoom / linterna) sin fallar en Safari
        try {
          const caps = track.getCapabilities ? track.getCapabilities() : {};
          if (caps && caps.zoom && caps.zoom.max > caps.zoom.min) {
            setZoomInfo({
              min: caps.zoom.min ?? 1,
              max: caps.zoom.max ?? 1,
              step: caps.zoom.step ?? 0.1
            });
            setZoomActual(caps.zoom.min ?? 1);
          }
          if (caps && caps.torch) {
            setTieneLinterna(true);
          }
        } catch (e) {}

        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play().catch(() => {});

        if (!activo) {
          detenerCamara();
          return;
        }

        if (!canvasRef.current) {
          canvasRef.current = document.createElement('canvas');
        }
        const canvas = canvasRef.current;
        const ctx = canvas.getContext('2d');

        setEstado('activo');

        const escanearFrame = async () => {
          if (!activo) return;

          const ahora = Date.now();
          const v = videoRef.current;

          if (v && v.readyState >= 2 && v.videoWidth > 0 && v.videoHeight > 0 && ahora >= bloqueadoHastaMs) {
            try {
              const vw = v.videoWidth;
              const vh = v.videoHeight;
              // Recorte central (88% ancho x 50% alto) para acelerar el motor WASM
              const sw = Math.floor(vw * 0.88);
              const sh = Math.floor(vh * 0.50);
              const sx = Math.floor((vw - sw) / 2);
              const sy = Math.floor((vh - sh) / 2);

              const maxDim = Math.max(sw, sh);
              const escala = maxDim > 960 ? 960 / maxDim : 1;
              const dw = Math.floor(sw * escala);
              const dh = Math.floor(sh * escala);

              if (canvas.width !== dw || canvas.height !== dh) {
                canvas.width = dw;
                canvas.height = dh;
              }

              ctx.drawImage(v, sx, sy, sw, sh, 0, 0, dw, dh);
              const resultados = await detector.detect(canvas);

              if (!activo) return;

              if (resultados && resultados.length > 0) {
                const raw = (resultados[0].rawValue || '').trim();
                const mismoCodigo = raw === ultimoTexto && ahora - ultimaLecturaMs < 1800;

                if (raw && !mismoCodigo) {
                  ultimoTexto = raw;
                  ultimaLecturaMs = ahora;
                  setUltimoCodigo(raw);

                  const resultadoScan = onScanRef.current ? onScanRef.current(raw) : true;
                  const exito = resultadoScan !== false;

                  emitirBeep(exito);
                  if (navigator.vibrate) navigator.vibrate(exito ? 60 : [40, 40, 40]);

                  setEstado(exito ? 'ok' : 'error');

                  if (!continuoRef.current) {
                    activo = false;
                    setTimeout(() => {
                      detenerCamara();
                      if (onCloseRef.current) onCloseRef.current();
                    }, 300);
                    return;
                  }

                  // Pausa breve en modo continuo para no disparar varias veces por producto
                  bloqueadoHastaMs = ahora + 600;
                  setTimeout(() => {
                    if (activo) {
                      setEstado('activo');
                      setMensajeError('');
                    }
                  }, 600);
                }
              }
            } catch (err) {
              // Ignorar fotogramas vacíos o interrupciones transitorias de WebKit
            }
          }

          if (activo) {
            timerId = setTimeout(escanearFrame, 60);
          }
        };

        timerId = setTimeout(escanearFrame, 120);
      } catch (err) {
        detenerCamara();
        if (!activo) return;
        setEstado('error');
        if (err && err.name === 'NotAllowedError') {
          setMensajeError('Permiso de cámara denegado. Habilítalo en Ajustes de Safari.');
        } else if (err && err.name === 'NotFoundError') {
          setMensajeError('No se encontró una cámara disponible en este dispositivo.');
        } else {
          setMensajeError('No se pudo iniciar la cámara o el lector WebAssembly.');
        }
      }
    };

    iniciar();

    return () => {
      activo = false;
      detenerCamara();
    };
  }, []);

  const alternarZoom = async () => {
    const track = trackRef.current;
    if (!track || !zoomInfo) return;
    const opciones = [1, 1.5, 2].filter((z) => z >= zoomInfo.min && z <= zoomInfo.max);
    if (opciones.length === 0) return;
    const actualIdx = opciones.findIndex((z) => Math.abs(z - zoomActual) < 0.15);
    const siguiente = opciones[(actualIdx + 1) % opciones.length];
    try {
      await track.applyConstraints({ advanced: [{ zoom: siguiente }] });
      setZoomActual(siguiente);
    } catch (e) {}
  };

  const alternarLinterna = async () => {
    const track = trackRef.current;
    if (!track || !tieneLinterna) return;
    const nuevo = !linternaActiva;
    try {
      await track.applyConstraints({ advanced: [{ torch: nuevo }] });
      setLinternaActiva(nuevo);
    } catch (e) {}
  };

  return (
    <div className="scanner-box scanner-wasm-card">
      <div className="scanner-topbar">
        <span className="scanner-title">{titulo}</span>
        <div className="scanner-controls">
          {zoomInfo && (
            <button type="button" className="scanner-chip-btn" onClick={alternarZoom}>
              <ZoomIn size={14} />
              <span>{zoomActual}x</span>
            </button>
          )}
          {tieneLinterna && (
            <button
              type="button"
              className={`scanner-chip-btn ${linternaActiva ? 'activo' : ''}`}
              onClick={alternarLinterna}
              aria-label="Linterna"
            >
              <Zap size={14} />
            </button>
          )}
          {permitirContinuo && (
            <button
              type="button"
              className={`scanner-chip-btn ${modoContinuo ? 'activo' : ''}`}
              onClick={() => setModoContinuo((prev) => !prev)}
            >
              <span>{modoContinuo ? 'Continuo' : '1 código'}</span>
            </button>
          )}
          <button type="button" className="scanner-close-btn" onClick={onClose} aria-label="Cerrar escáner">
            <X size={16} />
          </button>
        </div>
      </div>

      <div className="scanner-viewport">
        <video ref={videoRef} playsInline muted autoPlay className="scanner-video" />
        <div
          className={`scanner-guide ${
            estado === 'ok' ? 'guide-ok' : estado === 'error' ? 'guide-error' : ''
          }`}
        >
          <span className="scanner-laser" />
        </div>
        {estado === 'iniciando' && (
          <div className="scanner-loading-overlay">Iniciando cámara y motor rápido...</div>
        )}
      </div>

      <div className="scanner-status-bar">
        {mensajeError ? (
          <span className="scanner-msg scanner-msg-error">{mensajeError}</span>
        ) : feedback ? (
          <span
            className={`scanner-msg ${
              feedback.tipo === 'ok' ? 'scanner-msg-ok' : 'scanner-msg-error'
            }`}
          >
            {feedback.texto}
          </span>
        ) : ultimoCodigo ? (
          <span className="scanner-msg scanner-msg-ok">Leído: {ultimoCodigo}</span>
        ) : (
          <span className="scanner-msg">
            Apunta el código dentro del recuadro (15–20 cm en iPhone)
          </span>
        )}
      </div>
    </div>
  );
}

function App() {
  const [usuario, setUsuario] = useState('');
  const [password, setPassword] = useState('');
  const [mensaje, setMensaje] = useState('');
  const [logeado, setLogeado] = useState(false);
  const [esSuperAdmin, setEsSuperAdmin] = useState(false);
  const [vistaActual, setVistaActual] = useState('dashboard');
  const [menuAbierto, setMenuAbierto] = useState(false);

  // SuperAdmin Data
  const [listaBodegas, setListaBodegas] = useState([]);
  const [formNuevaTienda, setFormNuevaTienda] = useState({ nombre_tienda: '', usuario_admin: '', password: '' });

  // Tasa
  const [nuevaTasa, setNuevaTasa] = useState('');
  const [tasaGuardada, setTasaGuardada] = useState(1);

  // Inventario
  const [productos, setProductos] = useState([]);
  const [subInventario, setSubInventario] = useState('crear');
  const [formCrear, setFormCrear] = useState({ codigo: '', nombre: '', stock: '', precio_adquisicion: '', precio_venta: '' });
  const [formRestock, setFormRestock] = useState({ producto_id: '', cantidad_sumar: '', precio_adquisicion: '', precio_venta: '' });
  const [formPrecio, setFormPrecio] = useState({ producto_id: '', precio_venta: '' });
  const [escaneandoInv, setEscaneandoInv] = useState(false);

  // POS
  const [busquedaPOS, setBusquedaPOS] = useState('');
  const [carrito, setCarrito] = useState([]);
  const [formaPagoPOS, setFormaPagoPOS] = useState('Efectivo en Dólares');
  const [datosFiadoPOS, setDatosFiadoPOS] = useState({
    cliente_nombre: '',
    cliente_telefono: '',
    abono_inicial: '',
    forma_pago_inicial: 'Efectivo en Dólares'
  });
  const [escaneandoPOS, setEscaneandoPOS] = useState(false);
  const [feedbackScan, setFeedbackScan] = useState(null);

  // Créditos / Fiados
  const [creditos, setCreditos] = useState([]);
  const [filtroCreditos, setFiltroCreditos] = useState('pendiente');
  const [busquedaCredito, setBusquedaCredito] = useState('');
  const [mostrarFormCreditoManual, setMostrarFormCreditoManual] = useState(false);
  const [formCreditoManual, setFormCreditoManual] = useState({
    cliente_nombre: '',
    cliente_telefono: '',
    monto_total: '',
    abono_inicial: '',
    forma_pago_inicial: 'Efectivo en Dólares',
    descripcion: ''
  });
  const [creditoSeleccionado, setCreditoSeleccionado] = useState(null);
  const [abonosCredito, setAbonosCredito] = useState([]);
  const [formAbono, setFormAbono] = useState({
    monto_usd: '',
    forma_pago: 'Efectivo en Dólares',
    nota: ''
  });

  // Transacción Simple
  const [formSimple, setFormSimple] = useState({
    tipo: 'Ingreso',
    categoria: 'Servicios',
    monto_usd: '',
    forma_pago: 'Efectivo en Dólares',
    descripcion: ''
  });

  // Movimientos y Dashboard
  const [transacciones, setTransacciones] = useState([]);
  const [filtroTiempo, setFiltroTiempo] = useState('completo');
  const [papeleraProds, setPapeleraProds] = useState([]);
  const [papeleraTrans, setPapeleraTrans] = useState([]);
  const [facturaSeleccionada, setFacturaSeleccionada] = useState(null);
  const [detallesFactura, setDetallesFactura] = useState([]);

  // Total del carrito siempre sincronizado (evita desfases al escanear seguido)
  const totalPOS = +carrito
    .reduce((acc, item) => acc + parseFloat(item.precio_venta || 0) * item.cantidad, 0)
    .toFixed(2);

  const cerrarEscaneres = () => {
    setEscaneandoPOS(false);
    setEscaneandoInv(false);
    setFeedbackScan(null);
  };

  const cambiarVista = (vista) => {
    cerrarEscaneres();
    setVistaActual(vista);
    setMenuAbierto(false);
  };

  useEffect(() => {
    if (logeado) {
      if (esSuperAdmin) {
        cargarBodegasSuperAdmin();
      } else {
        cargarTasaActual();
        cargarTransacciones();
        cargarCreditos();
        if (vistaActual === 'inventario' || vistaActual === 'pos') cargarProductos();
        if (vistaActual === 'papelera') cargarPapelera();
      }
    }
  }, [vistaActual, logeado, esSuperAdmin]);

  const fetchAPI = async (ruta, metodo = 'GET', body = null) => {
    const token = localStorage.getItem('tokenBodex');
    const opciones = {
      method: metodo,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      }
    };
    if (body) opciones.body = JSON.stringify(body);
    return await fetch(`https://bodex-backend.onrender.com/api/${ruta}`, opciones);
  };

  const iniciarSesion = async (e) => {
    e.preventDefault();
    setMensaje('Conectando...');
    try {
      const res = await fetch('https://bodex-backend.onrender.com/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ usuario_admin: usuario, password })
      });
      const datos = await res.json();
      if (res.ok) {
        localStorage.setItem('tokenBodex', datos.token);
        setLogeado(true);
        setEsSuperAdmin(usuario === 'superadmin');
        setMensaje('');
      } else {
        setMensaje(datos.error);
      }
    } catch (e) {
      setMensaje('Error de conexión.');
    }
  };

  const cerrarSesion = () => {
    cerrarEscaneres();
    setLogeado(false);
    setEsSuperAdmin(false);
    setUsuario('');
    setPassword('');
    setMensaje('');
    localStorage.removeItem('tokenBodex');
    setVistaActual('dashboard');
    setMenuAbierto(false);

    setTransacciones([]);
    setProductos([]);
    setCarrito([]);
    setCreditos([]);
    setCreditoSeleccionado(null);
    setAbonosCredito([]);
    setPapeleraProds([]);
    setPapeleraTrans([]);
    setListaBodegas([]);
    setFacturaSeleccionada(null);
    setDetallesFactura([]);
  };

  // Funciones SuperAdmin
  const cargarBodegasSuperAdmin = async () => {
    const res = await fetch('https://bodex-backend.onrender.com/api/superadmin/bodegas');
    if (res.ok) setListaBodegas(await res.json());
  };

  const crearNuevaTiendaAdmin = async (e) => {
    e.preventDefault();
    const res = await fetch('https://bodex-backend.onrender.com/api/bodegas', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(formNuevaTienda)
    });
    if (res.ok) {
      alert('Tienda/Cliente creado con éxito');
      setFormNuevaTienda({ nombre_tienda: '', usuario_admin: '', password: '' });
      cargarBodegasSuperAdmin();
    } else {
      alert('Error creando tienda');
    }
  };

  const cambiarEstadoTienda = async (id, estadoActual) => {
    const nuevoEstado = estadoActual === 'activo' ? 'congelado' : 'activo';
    const res = await fetch(`https://bodex-backend.onrender.com/api/superadmin/bodegas/${id}/estado`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ estado: nuevoEstado })
    });
    if (res.ok) cargarBodegasSuperAdmin();
  };

  const borrarTiendaAdmin = async (id) => {
    if (!window.confirm('¿Eliminar esta tienda por completo?')) return;
    const res = await fetch(`https://bodex-backend.onrender.com/api/superadmin/bodegas/${id}`, { method: 'DELETE' });
    if (res.ok) cargarBodegasSuperAdmin();
  };

  const actualizarFechasPago = async (id, proximo) => {
    const hoy = new Date().toISOString().split('T')[0];
    const res = await fetch(`https://bodex-backend.onrender.com/api/superadmin/bodegas/${id}/pagos`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ultimo_pago: hoy, proximo_pago: proximo })
    });
    if (res.ok) {
      alert('Pago registrado y fechas actualizadas');
      cargarBodegasSuperAdmin();
    }
  };

  // Funciones normales de Tienda
  const cargarTasaActual = async () => {
    const res = await fetchAPI('tasa');
    if (res.ok) {
      const datos = await res.json();
      if (datos.tasa) setTasaGuardada(parseFloat(datos.tasa));
    }
  };

  const guardarTasa = async (e) => {
    e.preventDefault();
    const res = await fetchAPI('tasa', 'POST', { tasa: parseFloat(nuevaTasa) });
    if (res.ok) {
      const datos = await res.json();
      setTasaGuardada(parseFloat(datos.registro.tasa));
      setNuevaTasa('');
      alert('Tasa actualizada');
    }
  };

  const cargarProductos = async () => {
    const res = await fetchAPI('productos');
    if (res.ok) setProductos(await res.json());
  };

  const cargarTransacciones = async () => {
    const res = await fetchAPI('transacciones');
    if (res.ok) setTransacciones(await res.json());
  };

  const cargarCreditos = async () => {
    const res = await fetchAPI('creditos');
    if (res.ok) setCreditos(await res.json());
  };

  const cargarPapelera = async () => {
    const res = await fetchAPI('papelera');
    if (res.ok) {
      const datos = await res.json();
      setPapeleraProds(datos.productos);
      setPapeleraTrans(datos.transacciones);
    }
  };

  const enviarA_Papelera = async (tipo, id) => {
    if (!window.confirm('¿Enviar a papelera?')) return;
    const ruta = tipo === 'producto' ? `productos/${id}/papelera` : `transacciones/${id}/papelera`;
    const res = await fetchAPI(ruta, 'PUT');
    if (res.ok) {
      cargarProductos();
      cargarTransacciones();
    }
  };

  const restaurarItem = async (tipo, id) => {
    const ruta = tipo === 'producto' ? `productos/${id}/restaurar` : `transacciones/${id}/restaurar`;
    const res = await fetchAPI(ruta, 'PUT');
    if (res.ok) cargarPapelera();
  };

  const borrarPermanente = async (tipo, id) => {
    if (!window.confirm('¿Borrar definitivamente?')) return;
    const ruta = tipo === 'producto' ? `productos/${id}/permanente` : `transacciones/${id}/permanente`;
    const res = await fetchAPI(ruta, 'DELETE');
    if (res.ok) cargarPapelera();
  };

  const verDetallesFactura = async (tx) => {
    setFacturaSeleccionada(tx);
    const res = await fetchAPI(`transacciones/${tx.id}/detalles`);
    if (res.ok) setDetallesFactura(await res.json());
  };

  const registrarTransaccionSimple = async (e) => {
    e.preventDefault();
    const res = await fetchAPI('transacciones', 'POST', {
      tipo: formSimple.tipo,
      categoria: formSimple.categoria,
      monto_usd: parseFloat(formSimple.monto_usd),
      tasa_aplicada: tasaGuardada,
      forma_pago: formSimple.forma_pago,
      descripcion: formSimple.descripcion || 'Transacción simple'
    });
    if (res.ok) {
      alert('Movimiento registrado');
      setFormSimple({
        tipo: 'Ingreso',
        categoria: 'Servicios',
        monto_usd: '',
        forma_pago: 'Efectivo en Dólares',
        descripcion: ''
      });
      cargarTransacciones();
    }
  };

  const crearProducto = async (e) => {
    e.preventDefault();
    let payload = { ...formCrear };
    if (!payload.codigo || payload.codigo.trim() === '') {
      payload.codigo = 'BX-' + Math.floor(Math.random() * 90000 + 10000);
    }
    const res = await fetchAPI('productos', 'POST', payload);
    if (res.ok) {
      alert('Producto creado');
      setFormCrear({ codigo: '', nombre: '', stock: '', precio_adquisicion: '', precio_venta: '' });
      cargarProductos();
    }
  };

  const procesarRestock = async (e) => {
    e.preventDefault();
    const res = await fetchAPI('restock', 'POST', {
      producto_id: parseInt(formRestock.producto_id),
      cantidad_sumar: parseInt(formRestock.cantidad_sumar),
      precio_adquisicion: parseFloat(formRestock.precio_adquisicion),
      precio_venta: parseFloat(formRestock.precio_venta),
      tasa_aplicada: tasaGuardada
    });
    if (res.ok) {
      alert('Restock aplicado');
      setFormRestock({ producto_id: '', cantidad_sumar: '', precio_adquisicion: '', precio_venta: '' });
      cargarProductos();
    }
  };

  const actualizarPrecio = async (e) => {
    e.preventDefault();
    const res = await fetchAPI(`productos/${formPrecio.producto_id}/precio`, 'PUT', {
      precio_venta: parseFloat(formPrecio.precio_venta)
    });
    if (res.ok) {
      alert('Precio actualizado');
      setFormPrecio({ producto_id: '', precio_venta: '' });
      cargarProductos();
    }
  };

  const agregarAlCarrito = (prod, { silencioso = false } = {}) => {
    const existe = carrito.find((item) => item.id === prod.id);
    if (existe) {
      if (existe.cantidad >= prod.stock) {
        if (!silencioso) alert('No hay más stock');
        return false;
      }
      setCarrito((prev) =>
        prev.map((item) => (item.id === prod.id ? { ...item, cantidad: item.cantidad + 1 } : item))
      );
    } else {
      if (prod.stock < 1) {
        if (!silencioso) alert('Sin stock');
        return false;
      }
      setCarrito((prev) => [...prev, { ...prod, cantidad: 1 }]);
    }
    return true;
  };

  const disminuirDelCarrito = (prod) => {
    setCarrito((prev) =>
      prev.map((item) =>
        item.id === prod.id && item.cantidad > 1 ? { ...item, cantidad: item.cantidad - 1 } : item
      )
    );
  };

  const eliminarDelCarrito = (prod) => {
    setCarrito((prev) => prev.filter((item) => item.id !== prod.id));
  };

  const procesarCodigoPOS = (codigo) => {
    const limpio = codigo.trim();
    const encontrado = productos.find(
      (p) => p.codigo && p.codigo.toLowerCase() === limpio.toLowerCase()
    );
    if (!encontrado) {
      setFeedbackScan({ tipo: 'error', texto: `Código no encontrado: ${limpio}` });
      return false;
    }
    const ok = agregarAlCarrito(encontrado, { silencioso: true });
    if (ok) {
      setFeedbackScan({
        tipo: 'ok',
        texto: `Agregado: ${encontrado.nombre} ($${encontrado.precio_venta})`
      });
      return true;
    }
    setFeedbackScan({ tipo: 'error', texto: `Sin más stock: ${encontrado.nombre}` });
    return false;
  };

  const procesarVenta = async () => {
    if (carrito.length === 0) return alert('Carrito vacío');

    const detalle = carrito.map((i) => ({
      producto_id: i.id,
      nombre: i.nombre,
      cantidad: i.cantidad,
      precio_unitario: i.precio_venta
    }));

    if (formaPagoPOS === 'Fiado / Crédito') {
      if (!datosFiadoPOS.cliente_nombre.trim()) {
        return alert('Ingresa el nombre del cliente para registrar el fiado.');
      }
      const abonoIni = parseFloat(datosFiadoPOS.abono_inicial || 0);
      if (abonoIni < 0 || abonoIni > totalPOS) {
        return alert('El abono inicial no puede ser mayor al total de la venta.');
      }

      const res = await fetchAPI('creditos', 'POST', {
        cliente_nombre: datosFiadoPOS.cliente_nombre.trim(),
        cliente_telefono: datosFiadoPOS.cliente_telefono.trim(),
        monto_total: totalPOS,
        abono_inicial: abonoIni,
        forma_pago_inicial: datosFiadoPOS.forma_pago_inicial,
        tasa_aplicada: tasaGuardada,
        descripcion: 'Venta POS a crédito',
        carrito: detalle
      });

      if (res.ok) {
        alert(`Fiado registrado a nombre de ${datosFiadoPOS.cliente_nombre}`);
        setCarrito([]);
        setDatosFiadoPOS({
          cliente_nombre: '',
          cliente_telefono: '',
          abono_inicial: '',
          forma_pago_inicial: 'Efectivo en Dólares'
        });
        cargarCreditos();
        cargarTransacciones();
        cargarProductos();
      } else {
        alert('Error al registrar el fiado. Verifica que el backend tenga la ruta /api/creditos.');
      }
      return;
    }

    const res = await fetchAPI('transacciones', 'POST', {
      tipo: 'Ingreso',
      categoria: 'Ventas de Mercancía',
      monto_usd: totalPOS,
      tasa_aplicada: tasaGuardada,
      forma_pago: formaPagoPOS,
      descripcion: 'Venta POS',
      carrito: detalle
    });
    if (res.ok) {
      alert('Venta cobrada con éxito');
      setCarrito([]);
      cargarTransacciones();
      cargarProductos();
    }
  };

  // --- FUNCIONES DE CRÉDITOS / FIADOS ---
  const crearCreditoManual = async (e) => {
    e.preventDefault();
    const total = parseFloat(formCreditoManual.monto_total);
    const abonoIni = parseFloat(formCreditoManual.abono_inicial || 0);
    if (abonoIni > total) return alert('El abono inicial no puede superar el monto total.');

    const res = await fetchAPI('creditos', 'POST', {
      cliente_nombre: formCreditoManual.cliente_nombre.trim(),
      cliente_telefono: formCreditoManual.cliente_telefono.trim(),
      monto_total: total,
      abono_inicial: abonoIni,
      forma_pago_inicial: formCreditoManual.forma_pago_inicial,
      tasa_aplicada: tasaGuardada,
      descripcion: formCreditoManual.descripcion || 'Crédito personal manual',
      carrito: []
    });

    if (res.ok) {
      alert('Crédito registrado correctamente');
      setFormCreditoManual({
        cliente_nombre: '',
        cliente_telefono: '',
        monto_total: '',
        abono_inicial: '',
        forma_pago_inicial: 'Efectivo en Dólares',
        descripcion: ''
      });
      setMostrarFormCreditoManual(false);
      cargarCreditos();
      cargarTransacciones();
    }
  };

  const abrirDetalleCredito = async (cred) => {
    setCreditoSeleccionado(cred);
    setFormAbono({
      monto_usd: '',
      forma_pago: 'Efectivo en Dólares',
      nota: ''
    });
    const res = await fetchAPI(`creditos/${cred.id}/abonos`);
    if (res.ok) setAbonosCredito(await res.json());
    else setAbonosCredito([]);
  };

  const registrarAbono = async (e) => {
    e.preventDefault();
    if (!creditoSeleccionado) return;
    const monto = parseFloat(formAbono.monto_usd);
    if (isNaN(monto) || monto <= 0) return alert('Ingresa un monto válido.');
    if (monto > parseFloat(creditoSeleccionado.saldo_pendiente)) {
      return alert(`El abono no puede superar el saldo pendiente ($${creditoSeleccionado.saldo_pendiente}).`);
    }

    const res = await fetchAPI(`creditos/${creditoSeleccionado.id}/abonos`, 'POST', {
      monto_usd: monto,
      tasa_aplicada: tasaGuardada,
      forma_pago: formAbono.forma_pago,
      nota: formAbono.nota
    });

    if (res.ok) {
      const data = await res.json();
      alert(data.nuevoEstado === 'pagado' ? 'Crédito liquidado por completo' : 'Abono registrado con éxito');
      await cargarCreditos();
      await cargarTransacciones();
      if (data.nuevoEstado === 'pagado') {
        setCreditoSeleccionado(null);
      } else {
        const actualizado = {
          ...creditoSeleccionado,
          monto_abonado: +(parseFloat(creditoSeleccionado.monto_abonado) + monto).toFixed(2),
          saldo_pendiente: data.nuevoSaldo,
          estado: data.nuevoEstado
        };
        setCreditoSeleccionado(actualizado);
        setFormAbono({ monto_usd: '', forma_pago: 'Efectivo en Dólares', nota: '' });
        const resAb = await fetchAPI(`creditos/${creditoSeleccionado.id}/abonos`);
        if (resAb.ok) setAbonosCredito(await resAb.json());
      }
    }
  };

  const eliminarCredito = async (id) => {
    if (!window.confirm('¿Eliminar este registro de crédito?')) return;
    const res = await fetchAPI(`creditos/${id}`, 'DELETE');
    if (res.ok) cargarCreditos();
  };

  // Cálculos financieros
  const totalIngresos = transacciones
    .filter((t) => t.tipo === 'Ingreso')
    .reduce((acc, t) => acc + parseFloat(t.monto_usd), 0);
  const totalEgresos = transacciones
    .filter((t) => t.tipo === 'Egreso')
    .reduce((acc, t) => acc + parseFloat(t.monto_usd), 0);
  const balanceNeto = totalIngresos - totalEgresos;

  const creditosPendientes = creditos.filter((c) => c.estado === 'pendiente');
  const totalPorCobrar = creditosPendientes.reduce((acc, c) => acc + parseFloat(c.saldo_pendiente || 0), 0);
  const totalRecuperado = creditos.reduce((acc, c) => acc + parseFloat(c.monto_abonado || 0), 0);

  const agruparPor = (array, clave) =>
    array.reduce((acc, item) => {
      const k = item[clave] || 'Otros';
      acc[k] = (acc[k] || 0) + parseFloat(item.monto_usd);
      return acc;
    }, {});

  const ingresosPorCat = agruparPor(transacciones.filter((t) => t.tipo === 'Ingreso'), 'categoria');
  const egresosPorCat = agruparPor(transacciones.filter((t) => t.tipo === 'Egreso'), 'categoria');
  const ingresosPorMet = agruparPor(transacciones.filter((t) => t.tipo === 'Ingreso'), 'forma_pago');
  const egresosPorMet = agruparPor(transacciones.filter((t) => t.tipo === 'Egreso'), 'forma_pago');

  const transaccionesFiltradas = transacciones.filter((t) => {
    if (filtroTiempo === 'completo') return true;
    const fechaTx = new Date(t.fecha_hora);
    const hoy = new Date();
    if (filtroTiempo === 'hoy') return fechaTx.toDateString() === hoy.toDateString();
    if (filtroTiempo === 'semana') {
      const hace7 = new Date();
      hace7.setDate(hoy.getDate() - 7);
      return fechaTx >= hace7;
    }
    if (filtroTiempo === 'mes') return fechaTx.getMonth() === hoy.getMonth() && fechaTx.getFullYear() === hoy.getFullYear();
    if (filtroTiempo === 'año') return fechaTx.getFullYear() === hoy.getFullYear();
    return true;
  });

  const creditosFiltrados = creditos.filter((c) => {
    const coincideEstado = filtroCreditos === 'todos' ? true : c.estado === filtroCreditos;
    const coincideTexto =
      c.cliente_nombre.toLowerCase().includes(busquedaCredito.toLowerCase()) ||
      (c.cliente_telefono || '').toLowerCase().includes(busquedaCredito.toLowerCase());
    return coincideEstado && coincideTexto;
  });

  const titulosVista = {
    dashboard: 'Dashboard',
    tasa: 'Tasa Dólar',
    inventario: 'Inventario',
    pos: 'Punto de Venta',
    creditos: 'Créditos / Fiados',
    simple: 'Transacción Simple',
    movimientos: 'Movimientos',
    papelera: 'Papelera'
  };

  // --- LOGIN ---
  if (!logeado) {
    return (
      <div className="bodex-container">
        <header className="bodex-header">
          <h1>Bodex</h1>
          <p>Sistema Integral de Gestión</p>
        </header>
        <main className="bodex-main">
          <div className="card">
            <img src={logoMorado} alt="Bodex Logo" className="bodex-logo-login" />
            <h2>Bienvenido</h2>
            <p>Inicia sesión para continuar</p>
            <form onSubmit={iniciarSesion}>
              <input
                type="text"
                placeholder="Usuario"
                className="input-field"
                value={usuario}
                onChange={(e) => setUsuario(e.target.value)}
                required
              />
              <input
                type="password"
                placeholder="Contraseña"
                className="input-field"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
              <button type="submit" className="btn-primary">
                Entrar al Panel
              </button>
            </form>
            {mensaje && (
              <p className="mensaje-estado" style={{ color: '#d32f2f' }}>
                {mensaje}
              </p>
            )}
          </div>
        </main>
      </div>
    );
  }

  // --- VISTA SUPERADMIN (PANEL MAESTRO DE ALQUILERES) ---
  if (esSuperAdmin) {
    return (
      <div className="layout-panel">
        <div className={`overlay-menu ${menuAbierto ? 'activo' : ''}`} onClick={() => setMenuAbierto(false)} />

        <aside className={`sidebar ${menuAbierto ? 'abierta' : ''}`}>
          <div className="sidebar-header">
            <img src={logoBlanco} alt="Logo" className="sidebar-logo-main" />
            <span className="store-badge">Panel Maestro SaaS</span>
          </div>
          <nav className="sidebar-nav">
            <button type="button" className="nav-btn activo" onClick={() => cambiarVista('dashboard')}>
              <Building2 size={18} />
              <span>Gestión de Clientes</span>
            </button>
          </nav>
          <div className="sidebar-footer">
            <button type="button" className="btn-logout" onClick={cerrarSesion}>
              <LogOut size={18} />
              <span>Cerrar Sesión</span>
            </button>
          </div>
        </aside>

        <main className="panel-content">
          <div className="app-topbar">
            <button type="button" className="topbar-menu-btn" onClick={() => setMenuAbierto(true)} aria-label="Abrir menú">
              <Menu size={22} />
            </button>
            <span className="topbar-title">Bodex · Panel Maestro</span>
          </div>

          <div className="modulo">
            <div className="module-title">
              <Building2 size={24} className="title-icon" />
              <h2>Clientes Alquilados / Bodegas</h2>
            </div>
            <p className="module-subtitle">
              Crea cuentas para tus clientes, controla sus estados (congelado por falta de pago) y gestiona fechas de cobro.
            </p>

            <form onSubmit={crearNuevaTiendaAdmin} className="grid-form" style={{ marginTop: '20px' }}>
              <input
                type="text"
                placeholder="Nombre de Tienda"
                className="input-field"
                value={formNuevaTienda.nombre_tienda}
                onChange={(e) => setFormNuevaTienda({ ...formNuevaTienda, nombre_tienda: e.target.value })}
                required
              />
              <input
                type="text"
                placeholder="Usuario Cliente"
                className="input-field"
                value={formNuevaTienda.usuario_admin}
                onChange={(e) => setFormNuevaTienda({ ...formNuevaTienda, usuario_admin: e.target.value })}
                required
              />
              <input
                type="password"
                placeholder="Contraseña Inicial"
                className="input-field"
                value={formNuevaTienda.password}
                onChange={(e) => setFormNuevaTienda({ ...formNuevaTienda, password: e.target.value })}
                required
              />
              <button type="submit" className="btn-primary btn-with-icon" style={{ gridColumn: '1 / -1' }}>
                <Plus size={18} />
                <span>Registrar Nueva Tienda</span>
              </button>
            </form>

            <div className="table-responsive">
              <table className="tabla-bodex" style={{ marginTop: '24px' }}>
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Tienda</th>
                    <th>Usuario</th>
                    <th>Estado</th>
                    <th>Próximo Pago</th>
                    <th>Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {listaBodegas.map((b) => {
                    const vencido = b.proximo_pago && new Date(b.proximo_pago) < new Date();
                    return (
                      <tr key={b.id} style={{ backgroundColor: vencido ? '#fff5f5' : 'transparent' }}>
                        <td>{b.id}</td>
                        <td>
                          <b>{b.nombre_tienda}</b>
                        </td>
                        <td>{b.usuario_admin}</td>
                        <td>
                          <span
                            className={`status-pill ${b.estado === 'activo' ? 'status-activo' : 'status-congelado'}`}
                          >
                            {b.estado.toUpperCase()}
                          </span>
                        </td>
                        <td>
                          {b.proximo_pago || 'No fijada'}
                          {vencido && (
                            <span className="vencido-tag">
                              <AlertTriangle size={12} /> Vencido
                            </span>
                          )}
                        </td>
                        <td>
                          <div className="action-group">
                            <button
                              type="button"
                              className={b.estado === 'activo' ? 'btn-quitar' : 'btn-editar'}
                              onClick={() => cambiarEstadoTienda(b.id, b.estado)}
                            >
                              {b.estado === 'activo' ? (
                                <>
                                  <Snowflake size={14} /> Congelar
                                </>
                              ) : (
                                <>
                                  <Flame size={14} /> Descongelar
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              className="btn-editar"
                              onClick={() => {
                                const nuevaFecha = prompt(
                                  'Ingrese la nueva fecha de próximo pago (AAAA-MM-DD):',
                                  b.proximo_pago || ''
                                );
                                if (nuevaFecha) actualizarFechasPago(b.id, nuevaFecha);
                              }}
                            >
                              <Calendar size={14} /> Pago
                            </button>
                            <button type="button" className="btn-quitar" onClick={() => borrarTiendaAdmin(b.id)}>
                              <Trash2 size={14} /> Borrar
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </main>
      </div>
    );
  }

  // --- VISTA NORMAL DE TIENDA / CLIENTE ---
  return (
    <div className="layout-panel">
      <div className={`overlay-menu ${menuAbierto ? 'activo' : ''}`} onClick={() => setMenuAbierto(false)} />

      <aside className={`sidebar ${menuAbierto ? 'abierta' : ''}`}>
        <div className="sidebar-header">
          <img src={logoBlanco} alt="Logo" className="sidebar-logo-main" />
          <span className="store-badge">
            <Store size={14} />
            <span>Tienda: {usuario}</span>
          </span>
        </div>
        <nav className="sidebar-nav">
          <button
            type="button"
            className={vistaActual === 'dashboard' ? 'nav-btn activo' : 'nav-btn'}
            onClick={() => cambiarVista('dashboard')}
          >
            <LayoutDashboard size={18} />
            <span>Dashboard</span>
          </button>
          <button
            type="button"
            className={vistaActual === 'tasa' ? 'nav-btn activo' : 'nav-btn'}
            onClick={() => cambiarVista('tasa')}
          >
            <DollarSign size={18} />
            <span>Tasa Dólar</span>
          </button>
          <button
            type="button"
            className={vistaActual === 'inventario' ? 'nav-btn activo' : 'nav-btn'}
            onClick={() => cambiarVista('inventario')}
          >
            <Package size={18} />
            <span>Inventario</span>
          </button>
          <button
            type="button"
            className={vistaActual === 'pos' ? 'nav-btn activo' : 'nav-btn'}
            onClick={() => cambiarVista('pos')}
          >
            <ShoppingCart size={18} />
            <span>Punto de Venta</span>
          </button>
          <button
            type="button"
            className={vistaActual === 'creditos' ? 'nav-btn activo' : 'nav-btn'}
            onClick={() => cambiarVista('creditos')}
          >
            <HandCoins size={18} />
            <span>Créditos / Fiados</span>
            {creditosPendientes.length > 0 && (
              <span className="nav-badge">{creditosPendientes.length}</span>
            )}
          </button>
          <button
            type="button"
            className={vistaActual === 'simple' ? 'nav-btn activo' : 'nav-btn'}
            onClick={() => cambiarVista('simple')}
          >
            <Wallet size={18} />
            <span>Transacción Simple</span>
          </button>
          <button
            type="button"
            className={vistaActual === 'movimientos' ? 'nav-btn activo' : 'nav-btn'}
            onClick={() => cambiarVista('movimientos')}
          >
            <FileText size={18} />
            <span>Movimientos</span>
          </button>
          <button
            type="button"
            className={vistaActual === 'papelera' ? 'nav-btn activo' : 'nav-btn'}
            onClick={() => cambiarVista('papelera')}
          >
            <Trash2 size={18} />
            <span>Papelera</span>
          </button>
        </nav>
        <div className="sidebar-footer">
          <button type="button" className="btn-logout" onClick={cerrarSesion}>
            <LogOut size={18} />
            <span>Salir</span>
          </button>
        </div>
      </aside>

      <main className="panel-content">
        <div className="app-topbar">
          <button type="button" className="topbar-menu-btn" onClick={() => setMenuAbierto(true)} aria-label="Abrir menú">
            <Menu size={22} />
          </button>
          <div className="topbar-info">
            <span className="topbar-brand">Bodex</span>
            <span className="topbar-divider">/</span>
            <span className="topbar-title">{titulosVista[vistaActual]}</span>
          </div>
          <span className="topbar-rate">Bs. {tasaGuardada}</span>
        </div>

        {/* --- DASHBOARD --- */}
        {vistaActual === 'dashboard' && (
          <div className="modulo">
            <div className="module-title">
              <LayoutDashboard size={24} className="title-icon" />
              <h2>Dashboard Financiero General</h2>
            </div>

            <div className="dashboard-cards">
              <div className="dash-card card-verde">
                <div className="dash-card-head">
                  <h3>Total Ingresos</h3>
                  <TrendingUp size={20} />
                </div>
                <p>${totalIngresos.toFixed(2)}</p>
              </div>
              <div className="dash-card card-rojo">
                <div className="dash-card-head">
                  <h3>Total Egresos</h3>
                  <TrendingDown size={20} />
                </div>
                <p>${totalEgresos.toFixed(2)}</p>
              </div>
              <div className="dash-card card-morado">
                <div className="dash-card-head">
                  <h3>Balance Neto</h3>
                  <Wallet size={20} />
                </div>
                <p>${balanceNeto.toFixed(2)}</p>
              </div>
              <div
                className="dash-card card-naranja"
                style={{ cursor: 'pointer' }}
                onClick={() => cambiarVista('creditos')}
              >
                <div className="dash-card-head">
                  <h3>Por Cobrar (Fiados)</h3>
                  <HandCoins size={20} />
                </div>
                <p>${totalPorCobrar.toFixed(2)}</p>
              </div>
            </div>

            <div className="dash-sections-grid" style={{ marginTop: '24px' }}>
              <div className="dash-box">
                <h3 className="box-title" style={{ color: '#008060' }}>
                  <TrendingUp size={18} />
                  <span>Ingresos por Tipo de Cuenta</span>
                </h3>
                <ul className="dash-list">
                  {Object.entries(ingresosPorCat).map(([k, v]) => (
                    <li key={k}>
                      <span>{k}</span>
                      <b>${v.toFixed(2)}</b>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="dash-box">
                <h3 className="box-title" style={{ color: '#d32f2f' }}>
                  <TrendingDown size={18} />
                  <span>Egresos por Tipo de Cuenta</span>
                </h3>
                <ul className="dash-list">
                  {Object.entries(egresosPorCat).map(([k, v]) => (
                    <li key={k}>
                      <span>{k}</span>
                      <b>${v.toFixed(2)}</b>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="dash-sections-grid" style={{ marginTop: '20px' }}>
              <div className="dash-box">
                <h3 className="box-title" style={{ color: '#6a1b9a' }}>
                  <CreditCard size={18} />
                  <span>Ingresos por Método de Pago</span>
                </h3>
                <ul className="dash-list">
                  {Object.entries(ingresosPorMet).map(([k, v]) => (
                    <li key={k}>
                      <span>{k}</span>
                      <b>${v.toFixed(2)}</b>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="dash-box">
                <h3 className="box-title" style={{ color: '#6a1b9a' }}>
                  <Banknote size={18} />
                  <span>Egresos por Método de Pago</span>
                </h3>
                <ul className="dash-list">
                  {Object.entries(egresosPorMet).map(([k, v]) => (
                    <li key={k}>
                      <span>{k}</span>
                      <b>${v.toFixed(2)}</b>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        )}

        {/* --- TASA --- */}
        {vistaActual === 'tasa' && (
          <div className="modulo">
            <div className="module-title">
              <DollarSign size={24} className="title-icon" />
              <h2>Configuración de Tasa</h2>
            </div>
            <div className="tasa-card">
              <span className="tasa-label">Registrada Activa</span>
              <h3>Bs. {tasaGuardada}</h3>
              <form onSubmit={guardarTasa} className="tasa-form">
                <input
                  type="number"
                  step="0.01"
                  placeholder="Nueva tasa en Bs."
                  className="input-field"
                  value={nuevaTasa}
                  onChange={(e) => setNuevaTasa(e.target.value)}
                  required
                />
                <button type="submit" className="btn-primary">
                  Actualizar Tasa
                </button>
              </form>
            </div>
          </div>
        )}

        {/* --- INVENTARIO --- */}
        {vistaActual === 'inventario' && (
          <div className="modulo">
            <div className="module-title">
              <Package size={24} className="title-icon" />
              <h2>Gestión de Inventario</h2>
            </div>

            <div className="subnav-tabs">
              <button
                type="button"
                className={subInventario === 'crear' ? 'tab-btn activo' : 'tab-btn'}
                onClick={() => {
                  setSubInventario('crear');
                  setEscaneandoInv(false);
                }}
              >
                <Plus size={16} />
                <span>Crear</span>
              </button>
              <button
                type="button"
                className={subInventario === 'restock' ? 'tab-btn activo' : 'tab-btn'}
                onClick={() => {
                  setSubInventario('restock');
                  setEscaneandoInv(false);
                }}
              >
                <PackagePlus size={16} />
                <span>Restock</span>
              </button>
              <button
                type="button"
                className={subInventario === 'precios' ? 'tab-btn activo' : 'tab-btn'}
                onClick={() => {
                  setSubInventario('precios');
                  setEscaneandoInv(false);
                }}
              >
                <Tag size={16} />
                <span>Precios</span>
              </button>
            </div>

            {subInventario === 'crear' && (
              <form onSubmit={crearProducto} className="grid-form">
                {escaneandoInv && (
                  <div style={{ gridColumn: '1 / -1' }}>
                    <BarcodeScanner
                      titulo="Escanear código de barras"
                      permitirContinuo={false}
                      inicialContinuo={false}
                      onScan={(codigo) => {
                        setFormCrear((prev) => ({ ...prev, codigo }));
                        return true;
                      }}
                      onClose={() => setEscaneandoInv(false)}
                    />
                  </div>
                )}

                <div style={{ display: 'flex', gap: '10px', gridColumn: '1 / -1' }}>
                  <input
                    type="text"
                    placeholder="Código de Barras (Escanea o deja vacío)"
                    className="input-field"
                    value={formCrear.codigo}
                    onChange={(e) => setFormCrear({ ...formCrear, codigo: e.target.value })}
                    style={{ flex: 1, marginBottom: 0 }}
                  />
                  <button
                    type="button"
                    className="btn-editar"
                    onClick={() => {
                      desbloquearAudio();
                      setEscaneandoInv((prev) => !prev);
                    }}
                  >
                    {escaneandoInv ? (
                      <>
                        <X size={16} />
                        <span>Cerrar</span>
                      </>
                    ) : (
                      <>
                        <Camera size={16} />
                        <span>Escanear</span>
                      </>
                    )}
                  </button>
                </div>

                <input
                  type="text"
                  placeholder="Nombre"
                  className="input-field"
                  value={formCrear.nombre}
                  onChange={(e) => setFormCrear({ ...formCrear, nombre: e.target.value })}
                  required
                />
                <input
                  type="number"
                  placeholder="Stock"
                  className="input-field"
                  value={formCrear.stock}
                  onChange={(e) => setFormCrear({ ...formCrear, stock: e.target.value })}
                  required
                />
                <input
                  type="number"
                  step="0.01"
                  placeholder="Costo $"
                  className="input-field"
                  value={formCrear.precio_adquisicion}
                  onChange={(e) => setFormCrear({ ...formCrear, precio_adquisicion: e.target.value })}
                  required
                />
                <input
                  type="number"
                  step="0.01"
                  placeholder="Venta $"
                  className="input-field"
                  value={formCrear.precio_venta}
                  onChange={(e) => setFormCrear({ ...formCrear, precio_venta: e.target.value })}
                  required
                />
                <button type="submit" className="btn-primary">
                  Guardar
                </button>
              </form>
            )}

            {subInventario === 'restock' && (
              <form onSubmit={procesarRestock} className="grid-form">
                <select
                  className="input-field"
                  value={formRestock.producto_id}
                  onChange={(e) => setFormRestock({ ...formRestock, producto_id: e.target.value })}
                  required
                >
                  <option value="">Selecciona producto...</option>
                  {productos.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nombre} (Stock: {p.stock})
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  placeholder="Cantidad (+)"
                  className="input-field"
                  value={formRestock.cantidad_sumar}
                  onChange={(e) => setFormRestock({ ...formRestock, cantidad_sumar: e.target.value })}
                  required
                />
                <input
                  type="number"
                  step="0.01"
                  placeholder="Costo Adq. $"
                  className="input-field"
                  value={formRestock.precio_adquisicion}
                  onChange={(e) => setFormRestock({ ...formRestock, precio_adquisicion: e.target.value })}
                  required
                />
                <input
                  type="number"
                  step="0.01"
                  placeholder="Precio Venta $"
                  className="input-field"
                  value={formRestock.precio_venta}
                  onChange={(e) => setFormRestock({ ...formRestock, precio_venta: e.target.value })}
                  required
                />
                <button type="submit" className="btn-primary">
                  Registrar Restock
                </button>
              </form>
            )}

            {subInventario === 'precios' && (
              <form onSubmit={actualizarPrecio} className="grid-form">
                <select
                  className="input-field"
                  value={formPrecio.producto_id}
                  onChange={(e) => setFormPrecio({ ...formPrecio, producto_id: e.target.value })}
                  required
                >
                  <option value="">Selecciona producto...</option>
                  {productos.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nombre} (${p.precio_venta})
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  step="0.01"
                  placeholder="Nuevo Precio Venta $"
                  className="input-field"
                  value={formPrecio.precio_venta}
                  onChange={(e) => setFormPrecio({ ...formPrecio, precio_venta: e.target.value })}
                  required
                />
                <button type="submit" className="btn-primary">
                  Actualizar Precio
                </button>
              </form>
            )}

            <div className="table-responsive">
              <table className="tabla-bodex" style={{ marginTop: '24px' }}>
                <thead>
                  <tr>
                    <th>Código</th>
                    <th>Nombre</th>
                    <th>Stock</th>
                    <th>Costo</th>
                    <th>Venta</th>
                    <th>Margen</th>
                    <th>Acción</th>
                  </tr>
                </thead>
                <tbody>
                  {productos.map((p) => {
                    const costo = parseFloat(p.precio_adquisicion || 0);
                    const venta = parseFloat(p.precio_venta || 0);
                    const ganancia = (venta - costo).toFixed(2);
                    const pct = venta > 0 ? (((venta - costo) / venta) * 100).toFixed(1) : 0;
                    return (
                      <tr key={p.id}>
                        <td>
                          <span className="code-badge">{p.codigo}</span>
                        </td>
                        <td>
                          <b>{p.nombre}</b>
                        </td>
                        <td>{p.stock}</td>
                        <td>${costo.toFixed(2)}</td>
                        <td>${venta.toFixed(2)}</td>
                        <td>
                          <span className="txt-verde">
                            ${ganancia} ({pct}%)
                          </span>
                        </td>
                        <td>
                          <button type="button" className="btn-quitar" onClick={() => enviarA_Papelera('producto', p.id)}>
                            <Trash2 size={14} /> Papelera
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* --- PUNTO DE VENTA (POS) --- */}
        {vistaActual === 'pos' && (
          <div className="modulo pos-grid">
            <div className="pos-productos">
              <div className="pos-header-bar">
                <div className="module-title" style={{ marginBottom: 0 }}>
                  <ShoppingCart size={22} className="title-icon" />
                  <h2>POS · Tasa {tasaGuardada} Bs.</h2>
                </div>
                <button
                  type="button"
                  className="btn-editar"
                  onClick={() => {
                    desbloquearAudio();
                    setFeedbackScan(null);
                    setEscaneandoPOS((prev) => !prev);
                  }}
                >
                  {escaneandoPOS ? (
                    <>
                      <X size={16} /> Cerrar
                    </>
                  ) : (
                    <>
                      <Camera size={16} /> Cámara
                    </>
                  )}
                </button>
              </div>

              {escaneandoPOS && (
                <BarcodeScanner
                  titulo="Escáner rápido POS"
                  permitirContinuo={true}
                  inicialContinuo={true}
                  feedback={feedbackScan}
                  onScan={procesarCodigoPOS}
                  onClose={() => {
                    setEscaneandoPOS(false);
                    setFeedbackScan(null);
                  }}
                />
              )}

              <div className="search-input-wrap">
                <Search size={18} className="search-icon" />
                <input
                  type="text"
                  placeholder="Buscar o escanear con lector USB y presionar Enter..."
                  className="input-field search-field"
                  value={busquedaPOS}
                  onChange={(e) => setBusquedaPOS(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && busquedaPOS.trim() !== '') {
                      e.preventDefault();
                      const ok = procesarCodigoPOS(busquedaPOS);
                      if (ok) setBusquedaPOS('');
                    }
                  }}
                />
              </div>

              <div className="lista-grid">
                {productos
                  .filter(
                    (p) =>
                      p.nombre.toLowerCase().includes(busquedaPOS.toLowerCase()) ||
                      p.codigo.toLowerCase().includes(busquedaPOS.toLowerCase())
                  )
                  .map((p) => (
                    <div key={p.id} className="prod-card" onClick={() => agregarAlCarrito(p)}>
                      <h4>{p.nombre}</h4>
                      <p>${p.precio_venta}</p>
                      <small>Stock: {p.stock}</small>
                    </div>
                  ))}
              </div>
            </div>

            <div className="pos-carrito">
              <h2>Total: ${totalPOS.toFixed(2)}</h2>
              <p className="subtotal-bs">Bs. {(totalPOS * tasaGuardada).toFixed(2)}</p>

              <div style={{ marginBottom: '12px' }}>
                <label className="field-label">Método de Pago</label>
                <select
                  className="input-field"
                  value={formaPagoPOS}
                  onChange={(e) => setFormaPagoPOS(e.target.value)}
                >
                  {METODOS_PAGO.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                  <option value="Fiado / Crédito">Fiado / Crédito</option>
                </select>
              </div>

              {formaPagoPOS === 'Fiado / Crédito' && (
                <div className="fiado-pos-box">
                  <div className="fiado-pos-header">
                    <HandCoins size={16} />
                    <span>Datos del Crédito / Fiado</span>
                  </div>
                  <input
                    type="text"
                    placeholder="Nombre del cliente *"
                    className="input-field"
                    value={datosFiadoPOS.cliente_nombre}
                    onChange={(e) => setDatosFiadoPOS({ ...datosFiadoPOS, cliente_nombre: e.target.value })}
                    required
                  />
                  <input
                    type="text"
                    placeholder="Teléfono / WhatsApp (opcional)"
                    className="input-field"
                    value={datosFiadoPOS.cliente_telefono}
                    onChange={(e) => setDatosFiadoPOS({ ...datosFiadoPOS, cliente_telefono: e.target.value })}
                  />
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.2fr', gap: '8px' }}>
                    <input
                      type="number"
                      step="0.01"
                      placeholder="Abono inicial ($)"
                      className="input-field"
                      style={{ marginBottom: 0 }}
                      value={datosFiadoPOS.abono_inicial}
                      onChange={(e) => setDatosFiadoPOS({ ...datosFiadoPOS, abono_inicial: e.target.value })}
                    />
                    <select
                      className="input-field"
                      style={{ marginBottom: 0 }}
                      value={datosFiadoPOS.forma_pago_inicial}
                      onChange={(e) => setDatosFiadoPOS({ ...datosFiadoPOS, forma_pago_inicial: e.target.value })}
                    >
                      {METODOS_PAGO.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </div>
                  <small className="fiado-resumen-txt">
                    Quedará pendiente:{' '}
                    <b>
                      ${Math.max(0, totalPOS - parseFloat(datosFiadoPOS.abono_inicial || 0)).toFixed(2)}
                    </b>
                  </small>
                </div>
              )}

              <ul className="lista-carrito-cards">
                {carrito.map((c) => (
                  <li key={c.id} className="cart-item-card">
                    <div className="cart-item-top">
                      <div>
                        <span className="cart-item-name">{c.nombre}</span>
                        <span className="cart-item-unit">Monto por unidad: ${c.precio_venta}</span>
                      </div>
                      <span className="cart-item-subtotal">
                        ${(c.precio_venta * c.cantidad).toFixed(2)}
                      </span>
                    </div>

                    <div className="cart-item-bottom">
                      <div className="qty-stepper">
                        <button
                          type="button"
                          className="qty-btn qty-minus"
                          onClick={() => disminuirDelCarrito(c)}
                          aria-label="Disminuir"
                        >
                          <Minus size={18} />
                        </button>
                        <span className="qty-value">{c.cantidad}</span>
                        <button
                          type="button"
                          className="qty-btn qty-plus"
                          onClick={() => agregarAlCarrito(c)}
                          aria-label="Aumentar"
                        >
                          <Plus size={18} />
                        </button>
                      </div>

                      <button
                        type="button"
                        className="btn-remove-item"
                        onClick={() => eliminarDelCarrito(c)}
                      >
                        <Trash2 size={16} />
                        <span>Quitar</span>
                      </button>
                    </div>
                  </li>
                ))}
              </ul>

              <button
                type="button"
                onClick={procesarVenta}
                className={formaPagoPOS === 'Fiado / Crédito' ? 'btn-cobrar btn-fiado-submit' : 'btn-cobrar'}
              >
                {formaPagoPOS === 'Fiado / Crédito' ? (
                  <>
                    <HandCoins size={20} />
                    <span>REGISTRAR FIADO</span>
                  </>
                ) : (
                  <>
                    <CreditCard size={20} />
                    <span>COBRAR</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        {/* --- MÓDULO CRÉDITOS / FIADOS --- */}
        {vistaActual === 'creditos' && (
          <div className="modulo">
            <div className="pos-header-bar">
              <div className="module-title" style={{ marginBottom: 0 }}>
                <HandCoins size={24} className="title-icon" />
                <h2>Créditos y Fiados Personales</h2>
              </div>
              <button
                type="button"
                className="btn-editar"
                onClick={() => setMostrarFormCreditoManual(!mostrarFormCreditoManual)}
              >
                {mostrarFormCreditoManual ? (
                  <>
                    <X size={16} /> Cerrar
                  </>
                ) : (
                  <>
                    <Plus size={16} /> Nuevo Crédito
                  </>
                )}
              </button>
            </div>

            <div className="dashboard-cards" style={{ marginTop: '16px', marginBottom: '20px' }}>
              <div className="dash-card card-naranja">
                <div className="dash-card-head">
                  <h3>Saldo Por Cobrar</h3>
                  <Clock size={20} />
                </div>
                <p>${totalPorCobrar.toFixed(2)}</p>
                <small style={{ opacity: 0.9 }}>Bs. {(totalPorCobrar * tasaGuardada).toFixed(2)}</small>
              </div>
              <div className="dash-card card-verde">
                <div className="dash-card-head">
                  <h3>Total Abonado / Recuperado</h3>
                  <CheckCircle2 size={20} />
                </div>
                <p>${totalRecuperado.toFixed(2)}</p>
              </div>
              <div className="dash-card card-morado">
                <div className="dash-card-head">
                  <h3>Cuentas Activas</h3>
                  <User size={20} />
                </div>
                <p>{creditosPendientes.length}</p>
              </div>
            </div>

            {mostrarFormCreditoManual && (
              <form onSubmit={crearCreditoManual} className="grid-form fiado-manual-form">
                <input
                  type="text"
                  placeholder="Nombre del Cliente *"
                  className="input-field"
                  value={formCreditoManual.cliente_nombre}
                  onChange={(e) => setFormCreditoManual({ ...formCreditoManual, cliente_nombre: e.target.value })}
                  required
                />
                <input
                  type="text"
                  placeholder="Teléfono (opcional)"
                  className="input-field"
                  value={formCreditoManual.cliente_telefono}
                  onChange={(e) => setFormCreditoManual({ ...formCreditoManual, cliente_telefono: e.target.value })}
                />
                <input
                  type="number"
                  step="0.01"
                  placeholder="Monto Total Fiado ($) *"
                  className="input-field"
                  value={formCreditoManual.monto_total}
                  onChange={(e) => setFormCreditoManual({ ...formCreditoManual, monto_total: e.target.value })}
                  required
                />
                <input
                  type="number"
                  step="0.01"
                  placeholder="Abono Inicial ($)"
                  className="input-field"
                  value={formCreditoManual.abono_inicial}
                  onChange={(e) => setFormCreditoManual({ ...formCreditoManual, abono_inicial: e.target.value })}
                />
                <select
                  className="input-field"
                  value={formCreditoManual.forma_pago_inicial}
                  onChange={(e) => setFormCreditoManual({ ...formCreditoManual, forma_pago_inicial: e.target.value })}
                >
                  {METODOS_PAGO.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  placeholder="Concepto o detalle..."
                  className="input-field"
                  value={formCreditoManual.descripcion}
                  onChange={(e) => setFormCreditoManual({ ...formCreditoManual, descripcion: e.target.value })}
                />
                <button type="submit" className="btn-primary" style={{ gridColumn: '1 / -1' }}>
                  Guardar Crédito Personal
                </button>
              </form>
            )}

            <div className="filtros-container">
              <button
                type="button"
                className={filtroCreditos === 'pendiente' ? 'btn-filtro activo' : 'btn-filtro'}
                onClick={() => setFiltroCreditos('pendiente')}
              >
                Pendientes ({creditosPendientes.length})
              </button>
              <button
                type="button"
                className={filtroCreditos === 'pagado' ? 'btn-filtro activo' : 'btn-filtro'}
                onClick={() => setFiltroCreditos('pagado')}
              >
                Pagados
              </button>
              <button
                type="button"
                className={filtroCreditos === 'todos' ? 'btn-filtro activo' : 'btn-filtro'}
                onClick={() => setFiltroCreditos('todos')}
              >
                Todos
              </button>
            </div>

            <div className="search-input-wrap">
              <Search size={18} className="search-icon" />
              <input
                type="text"
                placeholder="Buscar cliente por nombre o teléfono..."
                className="input-field search-field"
                value={busquedaCredito}
                onChange={(e) => setBusquedaCredito(e.target.value)}
              />
            </div>

            <div className="creditos-grid">
              {creditosFiltrados.length === 0 ? (
                <p className="module-subtitle">No hay registros en esta categoría.</p>
              ) : (
                creditosFiltrados.map((c) => {
                  const total = parseFloat(c.monto_total || 0);
                  const abonado = parseFloat(c.monto_abonado || 0);
                  const saldo = parseFloat(c.saldo_pendiente || 0);
                  const pct = total > 0 ? Math.min(100, Math.round((abonado / total) * 100)) : 0;

                  return (
                    <div key={c.id} className="credito-card">
                      <div className="credito-card-top">
                        <div>
                          <h4 className="credito-cliente">
                            <User size={16} />
                            <span>{c.cliente_nombre}</span>
                          </h4>
                          {c.cliente_telefono && (
                            <span className="credito-tel">
                              <Phone size={12} /> {c.cliente_telefono}
                            </span>
                          )}
                          <span className="credito-fecha">
                            {new Date(c.fecha_creacion).toLocaleDateString()} · {c.descripcion}
                          </span>
                        </div>
                        <span
                          className={`status-pill ${
                            c.estado === 'pagado' ? 'status-activo' : 'status-pendiente'
                          }`}
                        >
                          {c.estado === 'pagado' ? 'PAGADO' : 'PENDIENTE'}
                        </span>
                      </div>

                      <div className="credito-montos">
                        <div>
                          <small>Total</small>
                          <b>${total.toFixed(2)}</b>
                        </div>
                        <div>
                          <small>Abonado</small>
                          <b className="txt-verde">${abonado.toFixed(2)}</b>
                        </div>
                        <div>
                          <small>Resta</small>
                          <b className="txt-rojo">${saldo.toFixed(2)}</b>
                        </div>
                      </div>

                      <div className="progress-bar-bg">
                        <div className="progress-bar-fill" style={{ width: `${pct}%` }} />
                      </div>

                      <div className="credito-actions">
                        <button
                          type="button"
                          className="btn-editar"
                          style={{ flex: 1 }}
                          onClick={() => abrirDetalleCredito(c)}
                        >
                          <DollarSign size={15} />
                          <span>{c.estado === 'pagado' ? 'Ver Historial' : 'Abonar / Detalle'}</span>
                        </button>
                        <button
                          type="button"
                          className="btn-quitar"
                          onClick={() => eliminarCredito(c.id)}
                          aria-label="Eliminar crédito"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {creditoSeleccionado && (
              <div className="modal-overlay" onClick={() => setCreditoSeleccionado(null)}>
                <div className="modal-card modal-credito" onClick={(e) => e.stopPropagation()}>
                  <div className="pos-header-bar" style={{ marginBottom: '10px' }}>
                    <div className="module-title" style={{ marginBottom: 0, borderBottom: 'none', paddingBottom: 0 }}>
                      <HandCoins size={22} className="title-icon" />
                      <h3 style={{ margin: 0 }}>{creditoSeleccionado.cliente_nombre}</h3>
                    </div>
                    <button
                      type="button"
                      className="btn-quitar"
                      style={{ padding: '6px' }}
                      onClick={() => setCreditoSeleccionado(null)}
                    >
                      <X size={16} />
                    </button>
                  </div>

                  <div className="credito-modal-summary">
                    <div>
                      <span>Total Crédito:</span>
                      <b>${parseFloat(creditoSeleccionado.monto_total).toFixed(2)}</b>
                    </div>
                    <div>
                      <span>Total Abonado:</span>
                      <b className="txt-verde">${parseFloat(creditoSeleccionado.monto_abonado).toFixed(2)}</b>
                    </div>
                    <div className="saldo-highlight">
                      <span>Saldo Pendiente:</span>
                      <b>
                        ${parseFloat(creditoSeleccionado.saldo_pendiente).toFixed(2)} (
                        {(parseFloat(creditoSeleccionado.saldo_pendiente) * tasaGuardada).toFixed(2)} Bs.)
                      </b>
                    </div>
                  </div>

                  {Array.isArray(creditoSeleccionado.productos_json) &&
                    creditoSeleccionado.productos_json.length > 0 && (
                      <div className="productos-fiados-box">
                        <small className="field-label">Productos incluidos:</small>
                        <ul>
                          {creditoSeleccionado.productos_json.map((item, idx) => (
                            <li key={idx}>
                              <span>
                                {item.nombre || `Producto #${item.producto_id}`} (x{item.cantidad})
                              </span>
                              <b>${(item.cantidad * parseFloat(item.precio_unitario)).toFixed(2)}</b>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                  {creditoSeleccionado.estado === 'pendiente' && (
                    <form onSubmit={registrarAbono} className="abono-form-box">
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                        <label className="field-label" style={{ marginBottom: 0 }}>
                          Registrar Nuevo Abono ($)
                        </label>
                        <button
                          type="button"
                          className="btn-liquidar-todo"
                          onClick={() =>
                            setFormAbono({
                              ...formAbono,
                              monto_usd: parseFloat(creditoSeleccionado.saldo_pendiente).toFixed(2)
                            })
                          }
                        >
                          Liquidar todo (${parseFloat(creditoSeleccionado.saldo_pendiente).toFixed(2)})
                        </button>
                      </div>

                      <input
                        type="number"
                        step="0.01"
                        placeholder="Monto a abonar en USD ($)"
                        className="input-field"
                        value={formAbono.monto_usd}
                        onChange={(e) => setFormAbono({ ...formAbono, monto_usd: e.target.value })}
                        required
                      />

                      <select
                        className="input-field"
                        value={formAbono.forma_pago}
                        onChange={(e) => setFormAbono({ ...formAbono, forma_pago: e.target.value })}
                      >
                        {METODOS_PAGO.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>

                      <input
                        type="text"
                        placeholder="Referencia / Nota (opcional)"
                        className="input-field"
                        value={formAbono.nota}
                        onChange={(e) => setFormAbono({ ...formAbono, nota: e.target.value })}
                      />

                      <button type="submit" className="btn-cobrar">
                        <CheckCircle2 size={18} />
                        <span>CONFIRMAR ABONO</span>
                      </button>
                    </form>
                  )}

                  <div style={{ marginTop: '18px' }}>
                    <h4 className="box-title" style={{ color: '#6a1b9a', fontSize: '14px' }}>
                      <History size={16} />
                      <span>Historial de Abonos</span>
                    </h4>
                    {abonosCredito.length === 0 ? (
                      <p style={{ fontSize: '13px', color: '#6b7280' }}>Aún no hay abonos registrados.</p>
                    ) : (
                      <ul className="dash-list" style={{ maxHeight: '160px', overflowY: 'auto' }}>
                        {abonosCredito.map((ab) => (
                          <li key={ab.id} style={{ flexDirection: 'column', gap: '2px' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                              <b>+${parseFloat(ab.monto_usd).toFixed(2)}</b>
                              <span className="code-badge">{ab.forma_pago}</span>
                            </div>
                            <small style={{ color: '#6b7280' }}>
                              {new Date(ab.fecha_hora).toLocaleString()} {ab.nota ? `· ${ab.nota}` : ''}
                            </small>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* --- TRANSACCIÓN SIMPLE --- */}
        {vistaActual === 'simple' && (
          <div className="modulo">
            <div className="module-title">
              <Wallet size={24} className="title-icon" />
              <h2>Transacción Simple</h2>
            </div>

            <form onSubmit={registrarTransaccionSimple} className="grid-form" style={{ marginTop: '20px' }}>
              <select
                className="input-field"
                value={formSimple.tipo}
                onChange={(e) => {
                  const nt = e.target.value;
                  setFormSimple({
                    ...formSimple,
                    tipo: nt,
                    categoria: nt === 'Ingreso' ? 'Cuentas por cobrar' : 'Gastos operativos'
                  });
                }}
              >
                <option value="Ingreso">Ingreso</option>
                <option value="Egreso">Egreso</option>
              </select>

              <select
                className="input-field"
                value={formSimple.categoria}
                onChange={(e) => setFormSimple({ ...formSimple, categoria: e.target.value })}
                required
              >
                {formSimple.tipo === 'Ingreso' ? (
                  <>
                    <option value="Cuentas por cobrar">Cuentas por cobrar</option>
                    <option value="Servicios">Servicios</option>
                    <option value="Inversiones">Inversiones</option>
                    <option value="Otros ingresos">Otros ingresos</option>
                  </>
                ) : (
                  <>
                    <option value="Gastos operativos">Gastos operativos</option>
                    <option value="Nómina">Nómina</option>
                    <option value="Impuestos">Impuestos</option>
                    <option value="Cuentas por pagar">Cuentas por pagar</option>
                    <option value="Otros egresos">Otros egresos</option>
                  </>
                )}
              </select>

              <input
                type="number"
                step="0.01"
                placeholder="Monto USD ($)"
                className="input-field"
                value={formSimple.monto_usd}
                onChange={(e) => setFormSimple({ ...formSimple, monto_usd: e.target.value })}
                required
              />

              <select
                className="input-field"
                value={formSimple.forma_pago}
                onChange={(e) => setFormSimple({ ...formSimple, forma_pago: e.target.value })}
              >
                {METODOS_PAGO.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>

              <input
                type="text"
                placeholder="Descripción..."
                className="input-field"
                value={formSimple.descripcion}
                onChange={(e) => setFormSimple({ ...formSimple, descripcion: e.target.value })}
                style={{ gridColumn: '1 / -1' }}
              />

              <button type="submit" className="btn-primary" style={{ gridColumn: '1 / -1' }}>
                Registrar
              </button>
            </form>
          </div>
        )}

        {/* --- MOVIMIENTOS --- */}
        {vistaActual === 'movimientos' && (
          <div className="modulo">
            <div className="module-title">
              <FileText size={24} className="title-icon" />
              <h2>Historial de Movimientos</h2>
            </div>

            <div className="filtros-container">
              <button
                type="button"
                className={filtroTiempo === 'hoy' ? 'btn-filtro activo' : 'btn-filtro'}
                onClick={() => setFiltroTiempo('hoy')}
              >
                Día
              </button>
              <button
                type="button"
                className={filtroTiempo === 'semana' ? 'btn-filtro activo' : 'btn-filtro'}
                onClick={() => setFiltroTiempo('semana')}
              >
                Semana
              </button>
              <button
                type="button"
                className={filtroTiempo === 'mes' ? 'btn-filtro activo' : 'btn-filtro'}
                onClick={() => setFiltroTiempo('mes')}
              >
                Mes
              </button>
              <button
                type="button"
                className={filtroTiempo === 'año' ? 'btn-filtro activo' : 'btn-filtro'}
                onClick={() => setFiltroTiempo('año')}
              >
                Año
              </button>
              <button
                type="button"
                className={filtroTiempo === 'completo' ? 'btn-filtro activo' : 'btn-filtro'}
                onClick={() => setFiltroTiempo('completo')}
              >
                Completo
              </button>
            </div>

            <div className="table-responsive">
              <table className="tabla-bodex">
                <thead>
                  <tr>
                    <th>Fecha</th>
                    <th>Tipo</th>
                    <th>Cuenta</th>
                    <th>Pago</th>
                    <th>Descripción</th>
                    <th>Monto</th>
                    <th>Acción</th>
                  </tr>
                </thead>
                <tbody>
                  {transaccionesFiltradas.map((t) => {
                    const tasaTx = parseFloat(t.tasa_aplicada || 1);
                    const montoBs = (parseFloat(t.monto_usd) * tasaTx).toFixed(2);
                    return (
                      <tr key={t.id}>
                        <td>{new Date(t.fecha_hora).toLocaleString()}</td>
                        <td className={t.tipo === 'Ingreso' ? 'txt-verde' : 'txt-rojo'}>{t.tipo}</td>
                        <td>{t.categoria}</td>
                        <td>{t.forma_pago}</td>
                        <td>{t.descripcion}</td>
                        <td>
                          <b>${t.monto_usd}</b> <small>({montoBs} Bs.)</small>
                        </td>
                        <td>
                          <div className="action-group">
                            {t.categoria === 'Ventas de Mercancía' && (
                              <button type="button" className="btn-editar" onClick={() => verDetallesFactura(t)}>
                                <Receipt size={14} /> Ver Factura
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn-quitar"
                              onClick={() => enviarA_Papelera('transaccion', t.id)}
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {facturaSeleccionada && (
              <div className="modal-overlay" onClick={() => setFacturaSeleccionada(null)}>
                <div className="modal-card" onClick={(e) => e.stopPropagation()}>
                  <div className="module-title">
                    <Receipt size={22} className="title-icon" />
                    <h3 style={{ margin: 0 }}>Resumen de Factura #{facturaSeleccionada.id}</h3>
                  </div>
                  <p>
                    <small>{new Date(facturaSeleccionada.fecha_hora).toLocaleString()}</small>
                  </p>
                  <hr style={{ margin: '12px 0', border: 'none', borderTop: '1px solid #eee' }} />
                  <ul style={{ listStyle: 'none', padding: 0, marginBottom: '15px' }}>
                    {detallesFactura.map((d, i) => (
                      <li
                        key={i}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          padding: '8px 0',
                          borderBottom: '1px dashed #eee'
                        }}
                      >
                        <span>
                          {d.nombre} (x{d.cantidad})
                        </span>
                        <b>${(d.cantidad * parseFloat(d.precio_unitario)).toFixed(2)}</b>
                      </li>
                    ))}
                  </ul>
                  <h4 style={{ color: '#6a1b9a' }}>
                    Total Pagado: ${facturaSeleccionada.monto_usd} (
                    {(
                      parseFloat(facturaSeleccionada.monto_usd) * parseFloat(facturaSeleccionada.tasa_aplicada)
                    ).toFixed(2)}{' '}
                    Bs.)
                  </h4>
                  <button
                    type="button"
                    className="btn-primary"
                    style={{ marginTop: '16px' }}
                    onClick={() => setFacturaSeleccionada(null)}
                  >
                    Cerrar Factura
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* --- PAPELERA --- */}
        {vistaActual === 'papelera' && (
          <div className="modulo">
            <div className="module-title">
              <Trash2 size={24} className="title-icon" />
              <h2>Papelera de Reciclaje</h2>
            </div>

            <h3 style={{ color: '#6a1b9a', marginTop: '20px', fontSize: '16px' }}>Productos</h3>
            <div className="table-responsive">
              <table className="tabla-bodex">
                <thead>
                  <tr>
                    <th>Nombre</th>
                    <th>Código</th>
                    <th>Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {papeleraProds.map((p) => (
                    <tr key={p.id}>
                      <td>{p.nombre}</td>
                      <td>{p.codigo}</td>
                      <td>
                        <div className="action-group">
                          <button type="button" className="btn-editar" onClick={() => restaurarItem('producto', p.id)}>
                            <RotateCcw size={14} /> Restaurar
                          </button>
                          <button type="button" className="btn-quitar" onClick={() => borrarPermanente('producto', p.id)}>
                            <Trash2 size={14} /> Borrar
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <h3 style={{ color: '#6a1b9a', marginTop: '28px', fontSize: '16px' }}>Movimientos</h3>
            <div className="table-responsive">
              <table className="tabla-bodex">
                <thead>
                  <tr>
                    <th>Fecha</th>
                    <th>Tipo</th>
                    <th>Descripción</th>
                    <th>Monto</th>
                    <th>Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {papeleraTrans.map((t) => (
                    <tr key={t.id}>
                      <td>{new Date(t.fecha_hora).toLocaleString()}</td>
                      <td>{t.tipo}</td>
                      <td>{t.descripcion}</td>
                      <td>${t.monto_usd}</td>
                      <td>
                        <div className="action-group">
                          <button type="button" className="btn-editar" onClick={() => restaurarItem('transaccion', t.id)}>
                            <RotateCcw size={14} /> Restaurar
                          </button>
                          <button type="button" className="btn-quitar" onClick={() => borrarPermanente('transaccion', t.id)}>
                            <Trash2 size={14} /> Borrar
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

export default App;
