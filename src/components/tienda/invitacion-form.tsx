'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, Check, Eye, EyeOff } from 'lucide-react';
import { formatearCuit, normalizarCuit, validarCuit } from '@/lib/import/numeros';
import { buildWhatsappCommercialUrl, postRegistroMayorista } from '@/lib/tienda-client';
import type { CondicionIvaCliente } from '@/lib/types';
import { MibiBlushPattern } from './mibi-art';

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
        <div className="rounded-2xl border-[1.5px] border-[#F1DCE5] bg-[#FFF4F8] p-8 space-y-4 shadow-[0_12px_30px_-12px_rgba(234,176,200,0.45)]">
          <p className="mibi-eyebrow text-[#8E2F5A]">Invitación Mayorista MIBI</p>
          <h1 className="text-[22px] font-bold mibi-display-title text-[#1F181B]">
            Este enlace privado ya no se encuentra vigente
          </h1>
          <p className="text-[13px] text-[#4A3E44] leading-relaxed">
            Por cuidado de nuestros comercios adheridos, MIBI renueva periódicamente los enlaces de
            alta mayorista. Solicitá el enlace actual por nuestro WhatsApp comercial o ingresá si ya
            tenés cuenta activa.
          </p>
          <div className="pt-2 flex flex-wrap gap-3">
            <a href={waUrl} target="_blank" rel="noopener noreferrer" className="mibi-btn-primary">
              <span>Solicitar enlace por WhatsApp</span>
              <ArrowRight className="w-4 h-4" />
            </a>
            <Link href="/tienda/ingresar" className="mibi-btn-secondary">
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
        <div className="rounded-2xl border-[1.5px] border-[#15803D]/30 bg-[#FFF4F8] p-8 space-y-4">
          <div className="w-10 h-10 rounded-full bg-[#DCFCE7] text-[#15803D] inline-flex items-center justify-center">
            <Check className="w-5 h-5" />
          </div>
          <h1 className="text-[22px] font-bold mibi-display-title text-[#1F181B]">
            Solicitud mayorista registrada
          </h1>
          <p className="text-[13px] text-[#4A3E44] leading-relaxed">
            Recibimos los datos fiscales de <strong>{nombreFantasia}</strong>. Nuestro equipo
            comercial revisará la cuenta y te confirmará por WhatsApp cuando quede habilitada para
            operar.
          </p>
          <Link href="/tienda/ingresar" className="mibi-btn-secondary inline-flex">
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
    <div className="max-w-[1120px] mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-12">
      <div className="mibi-fade-up grid grid-cols-1 lg:grid-cols-12 rounded-2xl border-[1.5px] border-[#F1DCE5] bg-white overflow-hidden shadow-[0_14px_34px_-14px_rgba(234,176,200,0.55)]">
        {/* Lateral rosa MIBI con arte propio */}
        <div className="relative lg:col-span-4 bg-[#FCEBF2] border-b lg:border-b-0 lg:border-r border-[#F1DCE5] p-6 sm:p-8 flex flex-col justify-between overflow-hidden">
          <div className="absolute inset-0 opacity-35 pointer-events-none">
            <MibiBlushPattern idPrefix="mibi-invite-waves" />
          </div>

          <div className="relative space-y-3">
            <img src="/mibi-logo-pink.png" alt="MIBI Kids" className="h-7 w-auto" />
            <p className="mibi-eyebrow text-[#8E2F5A]">Invitación Privada MIBI Kids</p>
            <h2 className="text-[22px] font-bold mibi-display-title text-[#1F181B]">
              Sumá tu comercio a nuestra tienda mayorista
            </h2>
            <p className="text-[13px] text-[#4A3E44] leading-relaxed">
              Activá tu cuenta al instante y accedé al catálogo completo con stock real y despacho
              a todo el país.
            </p>
          </div>

          <div className="relative mt-6 rounded-2xl border-2 border-white bg-[#FAF5F7] aspect-[820/820] overflow-hidden shadow-[0_8px_22px_-8px_rgba(31,24,27,0.14)]">
            <img
              src="/tienda/banners/hero-mobile-2.webp"
              alt="Colección verano MIBI Kids"
              className="w-full h-full object-cover"
            />
          </div>
        </div>

        {/* Formulario luminoso */}
        <div className="lg:col-span-8 bg-[#FFFDFE]">
          <div className="bg-[#FFF4F8] border-b border-[#F1DCE5] px-6 sm:px-8 py-5 space-y-1">
            <p className="mibi-eyebrow text-[#8E2F5A]">Registro Exclusivo B2B</p>
            <h1 className="text-[24px] font-bold mibi-display-title text-[#1F181B]">
              Alta de comercio mayorista
            </h1>
            <p className="text-[13px] text-[#4A3E44]">
              Completá tus datos fiscales y de despacho para ingresar de inmediato al catálogo.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="p-6 sm:p-8 space-y-6">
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
                <label className="block text-[12px] font-semibold text-[#1F181B] mb-1.5">
                  Razón social o titular *
                </label>
                <input
                  type="text"
                  required
                  value={razonSocial}
                  onChange={(e) => setRazonSocial(e.target.value)}
                  placeholder="Ej. Indumentaria Patagonia S.R.L."
                  className="mibi-input"
                />
              </div>

              <div>
                <label className="block text-[12px] font-semibold text-[#1F181B] mb-1.5">
                  Nombre del local / fantasía *
                </label>
                <input
                  type="text"
                  required
                  value={nombreFantasia}
                  onChange={(e) => setNombreFantasia(e.target.value)}
                  placeholder="Ej. Pequeños Exploradores"
                  className="mibi-input"
                />
              </div>

              <div>
                <label className="block text-[12px] font-semibold text-[#1F181B] mb-1.5">
                  CUIT (11 dígitos) *
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  value={cuitRaw}
                  onChange={(e) => handleCuitChange(e.target.value)}
                  placeholder="30-71234567-9"
                  className="mibi-input mibi-tabular"
                />
                {cuitValido === false && (
                  <p className="mt-1 text-[11px] text-[#B91C1C]">
                    El dígito verificador del CUIT no coincide.
                  </p>
                )}
                {cuitValido === true && (
                  <p className="mt-1 text-[11px] font-medium text-[#15803D]">CUIT verificado.</p>
                )}
              </div>

              <div>
                <label className="block text-[12px] font-semibold text-[#1F181B] mb-1.5">
                  Condición frente al IVA *
                </label>
                <select
                  value={condicionIva}
                  onChange={(e) => setCondicionIva(e.target.value as CondicionIvaCliente)}
                  className="mibi-input"
                >
                  <option value="RI">Responsable Inscripto (Factura A)</option>
                  <option value="MONOTRIBUTO">Monotributista</option>
                  <option value="EXENTO">Exento</option>
                  <option value="CF">Consumidor Final</option>
                </select>
              </div>
            </div>

            <div className="pt-4 border-t border-[#F1DCE5] grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-[12px] font-semibold text-[#1F181B] mb-1.5">
                  Email comercial *
                </label>
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="compras@tucomercio.com.ar"
                  className="mibi-input"
                />
              </div>

              <div>
                <label className="block text-[12px] font-semibold text-[#1F181B] mb-1.5">
                  Creá tu contraseña (mínimo 8 caracteres) *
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
                    className="mibi-input pr-11"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                    className="absolute right-0 top-0 h-11 w-11 inline-flex items-center justify-center text-[#76676F] hover:text-[#8E2F5A]"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-[12px] font-semibold text-[#1F181B] mb-1.5">
                  WhatsApp comercial *
                </label>
                <input
                  type="tel"
                  required
                  value={whatsapp}
                  onChange={(e) => setWhatsapp(e.target.value)}
                  placeholder="11 5555-4444"
                  className="mibi-input"
                />
              </div>

              <div>
                <label className="block text-[12px] font-semibold text-[#1F181B] mb-1.5">
                  Transporte habitual
                </label>
                <input
                  type="text"
                  list="mibi-transportes-list"
                  value={transporteHabitual}
                  onChange={(e) => setTransporteHabitual(e.target.value)}
                  placeholder="Elegí o escribí tu expreso"
                  className="mibi-input"
                />
                <datalist id="mibi-transportes-list">
                  {TRANSPORTES_SUGERIDOS.map((tr) => (
                    <option key={tr} value={tr} />
                  ))}
                </datalist>
              </div>
            </div>

            <div className="pt-4 border-t border-[#F1DCE5] grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-[12px] font-semibold text-[#1F181B] mb-1.5">
                  Domicilio de entrega de mercadería *
                </label>
                <input
                  type="text"
                  required
                  value={domicilioEntrega}
                  onChange={(e) => setDomicilioEntrega(e.target.value)}
                  placeholder="Calle, número, piso / depósito"
                  className="mibi-input"
                />
              </div>

              <div>
                <label className="block text-[12px] font-semibold text-[#1F181B] mb-1.5">
                  Localidad *
                </label>
                <input
                  type="text"
                  required
                  value={localidad}
                  onChange={(e) => setLocalidad(e.target.value)}
                  placeholder="Ej. San Carlos de Bariloche"
                  className="mibi-input"
                />
              </div>

              <div>
                <label className="block text-[12px] font-semibold text-[#1F181B] mb-1.5">
                  Provincia *
                </label>
                <input
                  type="text"
                  required
                  value={provincia}
                  onChange={(e) => setProvincia(e.target.value)}
                  placeholder="Ej. Río Negro"
                  className="mibi-input"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[12px] font-semibold text-[#1F181B] mb-1.5">
                  Domicilio fiscal (si difiere del de entrega)
                </label>
                <input
                  type="text"
                  value={domicilioFiscal}
                  onChange={(e) => setDomicilioFiscal(e.target.value)}
                  placeholder="Opcional si coincide con el domicilio de entrega"
                  className="mibi-input"
                />
              </div>
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-[#FEE2E2] border border-[#B91C1C]/30 text-[12px] text-[#B91C1C]"
              >
                {errorMsg}
              </div>
            )}

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2">
              <p className="text-[12px] text-[#4A3E44]">
                ¿Ya te registraste anteriormente?{' '}
                <Link
                  href="/tienda/ingresar"
                  className="font-semibold text-[#8E2F5A] underline underline-offset-4"
                >
                  Ingresar con tu email
                </Link>
              </p>
              <button type="submit" disabled={submitting} className="mibi-btn-primary">
                <span>
                  {submitting ? 'Activando cuenta...' : 'Crear cuenta y entrar al catálogo'}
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
