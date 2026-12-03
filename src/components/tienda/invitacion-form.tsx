'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, Check, Eye, EyeOff } from 'lucide-react';
import { formatearCuit, normalizarCuit, validarCuit } from '@/lib/import/numeros';
import { buildWhatsappCommercialUrl, postRegistroMayorista } from '@/lib/tienda-client';
import type { CondicionIvaCliente } from '@/lib/types';
import { MibiShowroomStamp } from './mibi-art';

interface InvitacionFormProps {
  claveInvitacion: string;
  valida: boolean;
  whatsappComercial: string;
}

const TRANSPORTES_SUGERIDOS = [
  'Andreani',
  'Vía Cargo',
  'OCA',
  'Expreso Cruz del Sur',
  'Buspack / Chevallier',
  'Retiro en depósito MIBI'
];

export function InvitacionForm({
  claveInvitacion,
  valida,
  whatsappComercial
}: InvitacionFormProps) {
  const router = useRouter();

  const [razonSocial, setRazonSocial] = useState('');
  const [nombreFantasia, setNombreFantasia] = useState('');
  const [cuitRaw, setCuitRaw] = useState('');
  const [condicionIva, setCondicionIva] = useState<CondicionIvaCliente>('RI');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [whatsapp, setWhatsapp] = useState('');
  const [domicilioFiscal, setDomicilioFiscal] = useState('');
  const [domicilioEntrega, setDomicilioEntrega] = useState('');
  const [localidad, setLocalidad] = useState('');
  const [provincia, setProvincia] = useState('');
  const [transporteHabitual, setTransporteHabitual] = useState('');
  const [honeypot, setHoneypot] = useState('');

  const [errorMsg, setErrorMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [pendienteAprobacion, setPendienteAprobacion] = useState(false);

  const cuitDigits = useMemo(() => normalizarCuit(cuitRaw), [cuitRaw]);
  const cuitValido = useMemo(
    () => (cuitDigits.length === 11 ? validarCuit(cuitDigits) : null),
    [cuitDigits]
  );

  const waUrl = buildWhatsappCommercialUrl(
    whatsappComercial,
    'Hola MIBI, necesito el enlace privado vigente para dar de alta mi comercio mayorista.'
  );

  if (!valida) {
    return (
      <div className="max-w-[620px] mx-auto px-4 py-14">
        <div className="rounded-[4px] border border-[#F0D4E0] border-l-[4px] border-l-[#F4B6CE] bg-[#FDF2F7] p-8 space-y-4">
          <p className="sr-eyebrow text-[#46464D]">Invitación Mayorista MIBI</p>
          <h1 className="text-[22px] font-medium sr-display-title text-[#111113]">
            Este enlace privado ya no se encuentra vigente
          </h1>
          <p className="text-[13px] text-[#46464D] leading-relaxed">
            Por resguardo de nuestros comercios adheridos, MIBI renueva periódicamente los enlaces de
            alta mayorista. Solicitá el enlace actual por WhatsApp o ingresá si ya tenés cuenta.
          </p>
          <div className="pt-2 flex flex-wrap gap-3">
            <a href={waUrl} target="_blank" rel="noopener noreferrer" className="sr-btn-pink">
              <span>Solicitar enlace por WhatsApp</span>
              <ArrowRight className="w-4 h-4" />
            </a>
            <Link href="/tienda/ingresar" className="sr-btn-outline">
              Ya tengo cuenta
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (pendienteAprobacion) {
    return (
      <div className="max-w-[620px] mx-auto px-4 py-14">
        <div className="rounded-[4px] border border-[#EAE7E3] border-l-[4px] border-l-[#14532D] bg-[#FBF9F7] p-8 space-y-4">
          <div className="w-9 h-9 rounded-[3px] bg-[#ECFDF5] border border-[#14532D] text-[#14532D] inline-flex items-center justify-center">
            <Check className="w-4 h-4" />
          </div>
          <h1 className="text-[22px] font-medium sr-display-title text-[#111113]">
            Solicitud mayorista registrada
          </h1>
          <p className="text-[13px] text-[#46464D] leading-relaxed">
            Recibimos los datos fiscales de <strong>{nombreFantasia}</strong>. Nuestro equipo
            comercial revisará la cuenta y te confirmará por WhatsApp cuando quede habilitada.
          </p>
          <Link href="/tienda/ingresar" className="sr-btn-outline inline-flex">
            Ir al ingreso de clientes
          </Link>
        </div>
      </div>
    );
  }

  const handleCuitChange = (val: string) => {
    const digits = val.replace(/\D/g, '').slice(0, 11);
    setCuitRaw(digits.length === 11 ? formatearCuit(digits) : val);
  };

  const handleSubmit = async (ev: React.FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    if (submitting) return;
    setErrorMsg('');

    if (!validarCuit(cuitDigits)) {
      setErrorMsg('El CUIT ingresado no es válido. Verificá los 11 dígitos.');
      return;
    }

    setSubmitting(true);
    const res = await postRegistroMayorista({
      claveInvitacion,
      razonSocial: razonSocial.trim(),
      nombreFantasia: nombreFantasia.trim(),
      cuit: cuitDigits,
      condicionIva,
      email: email.trim(),
      password,
      whatsapp: whatsapp.trim(),
      domicilioFiscal: domicilioFiscal.trim() || domicilioEntrega.trim(),
      domicilioEntrega: domicilioEntrega.trim(),
      localidad: localidad.trim(),
      provincia: provincia.trim(),
      transporteHabitual: transporteHabitual.trim(),
      website_url: honeypot
    });

    if (!res.ok) {
      setErrorMsg(res.error ?? 'No pudimos completar el alta mayorista.');
      setSubmitting(false);
      return;
    }

    if (res.data?.autoLogin) {
      router.push(res.data.redirectTo || '/tienda');
      router.refresh();
      return;
    }

    setPendienteAprobacion(true);
    setSubmitting(false);
  };

  return (
    <div className="max-w-[1160px] mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-12">
      <div className="sr-fade-up grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
        {/* Lateral Private Invitation */}
        <div className="lg:col-span-4 rounded-[4px] border border-[#F0D4E0] border-l-[4px] border-l-[#F4B6CE] bg-[#FDF2F7] p-6 sm:p-7 space-y-5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <img src="/mibi-logo-pink.png" alt="MIBI Kids" className="h-7 w-auto" />
            <MibiShowroomStamp label="ALTA PRIVADA B2B" />
          </div>

          <div className="space-y-2">
            <p className="sr-eyebrow text-[#46464D]">Invitación MIBI Kids</p>
            <h2 className="text-[20px] font-medium sr-display-title text-[#111113]">
              Activá tu cuenta mayorista
            </h2>
            <p className="text-[13px] text-[#46464D] leading-relaxed">
              Accedé al Showroom Privado, Line Sheet de carga rápida y despacho a todo el país.
            </p>
          </div>

          <div className="rounded-[4px] border border-[#EAE7E3] bg-white aspect-[4/5] overflow-hidden">
            <img
              src="/tienda/productos/poncho-shark-60x60-6514-2.webp"
              alt="Colección verano MIBI Kids"
              className="w-full h-full object-cover object-top"
            />
          </div>
        </div>

        {/* Formulario arquitectónico */}
        <div className="lg:col-span-8 bg-white rounded-[4px] border border-[#EAE7E3] p-6 sm:p-8">
          <div className="pb-5 mb-6 border-b border-[#EAE7E3] space-y-1">
            <p className="sr-eyebrow text-[#46464D]">Registro Exclusivo B2B</p>
            <h1 className="text-[24px] sm:text-[28px] font-medium sr-display-title text-[#111113]">
              Alta de comercio mayorista
            </h1>
            <p className="text-[13px] text-[#46464D]">
              Completá tus datos fiscales y de despacho para ingresar de inmediato al showroom.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-6">
            <div className="sr-only" aria-hidden="true">
              <label htmlFor="mibi-website-field">Sitio web</label>
              <input
                id="mibi-website-field"
                type="text"
                tabIndex={-1}
                autoComplete="off"
                value={honeypot}
                onChange={(e) => setHoneypot(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block sr-mono text-[11px] uppercase tracking-[0.06em] font-semibold text-[#111113] mb-1.5">
                  Razón social o titular *
                </label>
                <input
                  type="text"
                  required
                  value={razonSocial}
                  onChange={(e) => setRazonSocial(e.target.value)}
                  placeholder="Ej. Indumentaria Patagonia S.R.L."
                  className="sr-input"
                />
              </div>

              <div>
                <label className="block sr-mono text-[11px] uppercase tracking-[0.06em] font-semibold text-[#111113] mb-1.5">
                  Nombre del local / fantasía *
                </label>
                <input
                  type="text"
                  required
                  value={nombreFantasia}
                  onChange={(e) => setNombreFantasia(e.target.value)}
                  placeholder="Ej. Pequeños Exploradores"
                  className="sr-input"
                />
              </div>

              <div>
                <label className="block sr-mono text-[11px] uppercase tracking-[0.06em] font-semibold text-[#111113] mb-1.5">
                  CUIT (11 dígitos) *
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  value={cuitRaw}
                  onChange={(e) => handleCuitChange(e.target.value)}
                  placeholder="30-71234567-9"
                  className="sr-input sr-mono"
                />
                {cuitValido === false && (
                  <p className="mt-1 sr-mono text-[11px] text-[#991B1B]">
                    El dígito verificador del CUIT no coincide.
                  </p>
                )}
                {cuitValido === true && (
                  <p className="mt-1 sr-mono text-[11px] font-semibold text-[#14532D]">
                    CUIT verificado.
                  </p>
                )}
              </div>

              <div>
                <label className="block sr-mono text-[11px] uppercase tracking-[0.06em] font-semibold text-[#111113] mb-1.5">
                  Condición frente al IVA *
                </label>
                <select
                  value={condicionIva}
                  onChange={(e) => setCondicionIva(e.target.value as CondicionIvaCliente)}
                  className="sr-input"
                >
                  <option value="RI">Responsable Inscripto (Factura A)</option>
                  <option value="MONOTRIBUTO">Monotributista</option>
                  <option value="EXENTO">Exento</option>
                  <option value="CF">Consumidor Final</option>
                </select>
              </div>
            </div>

            <div className="pt-4 border-t border-[#EAE7E3] grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block sr-mono text-[11px] uppercase tracking-[0.06em] font-semibold text-[#111113] mb-1.5">
                  Email comercial *
                </label>
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="compras@tucomercio.com.ar"
                  className="sr-input sr-mono"
                />
              </div>

              <div>
                <label className="block sr-mono text-[11px] uppercase tracking-[0.06em] font-semibold text-[#111113] mb-1.5">
                  Contraseña (mínimo 8 caracteres) *
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Mínimo 8 caracteres"
                    className="sr-input pr-11"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                    className="absolute right-0.5 top-0 h-[42px] w-10 inline-flex items-center justify-center text-[#6E6E77] hover:text-[#111113]"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block sr-mono text-[11px] uppercase tracking-[0.06em] font-semibold text-[#111113] mb-1.5">
                  WhatsApp comercial *
                </label>
                <input
                  type="tel"
                  required
                  value={whatsapp}
                  onChange={(e) => setWhatsapp(e.target.value)}
                  placeholder="11 5555-4444"
                  className="sr-input sr-mono"
                />
              </div>

              <div>
                <label className="block sr-mono text-[11px] uppercase tracking-[0.06em] font-semibold text-[#111113] mb-1.5">
                  Transporte habitual
                </label>
                <input
                  type="text"
                  list="mibi-transportes-list"
                  value={transporteHabitual}
                  onChange={(e) => setTransporteHabitual(e.target.value)}
                  placeholder="Elegí o escribí tu expreso"
                  className="sr-input"
                />
                <datalist id="mibi-transportes-list">
                  {TRANSPORTES_SUGERIDOS.map((tr) => (
                    <option key={tr} value={tr} />
                  ))}
                </datalist>
              </div>
            </div>

            <div className="pt-4 border-t border-[#EAE7E3] grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block sr-mono text-[11px] uppercase tracking-[0.06em] font-semibold text-[#111113] mb-1.5">
                  Domicilio de entrega de mercadería *
                </label>
                <input
                  type="text"
                  required
                  value={domicilioEntrega}
                  onChange={(e) => setDomicilioEntrega(e.target.value)}
                  placeholder="Calle, número, piso / depósito"
                  className="sr-input"
                />
              </div>

              <div>
                <label className="block sr-mono text-[11px] uppercase tracking-[0.06em] font-semibold text-[#111113] mb-1.5">
                  Localidad *
                </label>
                <input
                  type="text"
                  required
                  value={localidad}
                  onChange={(e) => setLocalidad(e.target.value)}
                  placeholder="Ej. San Carlos de Bariloche"
                  className="sr-input"
                />
              </div>

              <div>
                <label className="block sr-mono text-[11px] uppercase tracking-[0.06em] font-semibold text-[#111113] mb-1.5">
                  Provincia *
                </label>
                <input
                  type="text"
                  required
                  value={provincia}
                  onChange={(e) => setProvincia(e.target.value)}
                  placeholder="Ej. Río Negro"
                  className="sr-input"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block sr-mono text-[11px] uppercase tracking-[0.06em] font-semibold text-[#111113] mb-1.5">
                  Domicilio fiscal (si difiere del de entrega)
                </label>
                <input
                  type="text"
                  value={domicilioFiscal}
                  onChange={(e) => setDomicilioFiscal(e.target.value)}
                  placeholder="Opcional si coincide con el domicilio de entrega"
                  className="sr-input"
                />
              </div>
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="p-3.5 rounded-[3px] border border-[#FECACA] bg-[#FEE2E2] text-[12px] font-medium text-[#991B1B]"
              >
                {errorMsg}
              </div>
            )}

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2">
              <p className="text-[12px] text-[#46464D]">
                ¿Ya te registraste anteriormente?{' '}
                <Link
                  href="/tienda/ingresar"
                  className="font-semibold text-[#111113] underline decoration-[#F4B6CE] decoration-2 underline-offset-4"
                >
                  Ingresar con tu email
                </Link>
              </p>
              <button type="submit" disabled={submitting} className="sr-btn-pink">
                <span>
                  {submitting ? 'Activando cuenta...' : 'Crear cuenta y entrar al showroom'}
                </span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
