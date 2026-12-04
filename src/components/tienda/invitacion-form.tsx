'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { formatearCuit, normalizarCuit, validarCuit } from '@/lib/import/numeros';
import { buildWhatsappCommercialUrl, postRegistroMayorista } from '@/lib/tienda-client';
import type { CondicionIvaCliente } from '@/lib/types';
import { HoverDropdown } from './hover-dropdown';

const CONDICION_IVA_OPTIONS = [
  { value: 'RI', label: 'Responsable Inscripto' },
  { value: 'MONOTRIBUTO', label: 'Monotributo' },
  { value: 'EXENTO', label: 'Exento' },
  { value: 'CF', label: 'Consumidor Final' }
] as const;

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
  'Retiro en depósito Mibi'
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
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [whatsapp, setWhatsapp] = useState('');
  const [domicilioFiscal, setDomicilioFiscal] = useState('');
  const [domicilioEntrega, setDomicilioEntrega] = useState('');
  const [localidad, setLocalidad] = useState('');
  const [provincia, setProvincia] = useState('');
  const [transporteHabitual, setTransporteHabitual] = useState('');
  const [honeypot, setHoneypot] = useState('');

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [errorMsg, setErrorMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [pendienteAprobacion, setPendienteAprobacion] = useState(false);

  const clearFieldError = (field: string) => {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const cuitDigits = useMemo(() => normalizarCuit(cuitRaw), [cuitRaw]);
  const cuitValido = useMemo(
    () => (cuitDigits.length === 11 ? validarCuit(cuitDigits) : null),
    [cuitDigits]
  );

  const waUrl = buildWhatsappCommercialUrl(
    whatsappComercial,
    'Hola Mibi, necesito el enlace privado vigente para dar de alta mi comercio mayorista.'
  );

  const handleCuitChange = (val: string) => {
    clearFieldError('cuit');
    const digits = val.replace(/\D/g, '').slice(0, 11);
    setCuitRaw(digits.length === 11 ? formatearCuit(digits) : val);
  };

  const handleSubmit = async (ev: React.FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    if (submitting) return;
    setErrorMsg('');

    const errors: Record<string, string> = {};
    if (razonSocial.trim().length < 2) {
      errors.razonSocial = 'Ingresá la razón social o nombre legal (mínimo 2 caracteres).';
    }
    if (nombreFantasia.trim().length < 2) {
      errors.nombreFantasia = 'Ingresá el nombre de fantasía o local (mínimo 2 caracteres).';
    }
    if (!validarCuit(cuitDigits)) {
      errors.cuit = 'Ingresá un CUIT válido de 11 dígitos.';
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      errors.email = 'Ingresá un email comercial válido.';
    }
    if (password.length < 8) {
      errors.password = 'La contraseña debe tener al menos 8 caracteres.';
    }
    if (confirmPassword !== password || confirmPassword.length === 0) {
      errors.confirmPassword = 'Las contraseñas ingresadas no coinciden.';
    }
    if (whatsapp.replace(/\D/g, '').length < 8) {
      errors.whatsapp = 'Ingresá un número de WhatsApp válido (mínimo 8 dígitos).';
    }
    if (domicilioEntrega.trim().length < 4) {
      errors.domicilioEntrega = 'Ingresá el domicilio de entrega completo.';
    }
    if (localidad.trim().length < 2) {
      errors.localidad = 'Ingresá tu localidad.';
    }
    if (provincia.trim().length < 2) {
      errors.provincia = 'Ingresá tu provincia.';
    }

    const orderedFields: Array<{ key: string; inputId: string }> = [
      { key: 'razonSocial', inputId: 'mibi-inv-razon' },
      { key: 'nombreFantasia', inputId: 'mibi-inv-fantasia' },
      { key: 'cuit', inputId: 'mibi-inv-cuit' },
      { key: 'email', inputId: 'mibi-inv-email' },
      { key: 'password', inputId: 'mibi-inv-pass' },
      { key: 'confirmPassword', inputId: 'mibi-inv-pass-confirm' },
      { key: 'whatsapp', inputId: 'mibi-inv-whatsapp' },
      { key: 'domicilioEntrega', inputId: 'mibi-inv-dom-entrega' },
      { key: 'localidad', inputId: 'mibi-inv-localidad' },
      { key: 'provincia', inputId: 'mibi-inv-provincia' }
    ];

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      const firstInvalid = orderedFields.find((f) => Boolean(errors[f.key]));
      if (firstInvalid && typeof document !== 'undefined') {
        const el = document.getElementById(firstInvalid.inputId);
        if (el) {
          el.focus();
          el.scrollIntoView({ block: 'center', behavior: 'smooth' });
        }
      }
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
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
        return;
      }

      if (res.data?.autoLogin) {
        router.push(res.data.redirectTo || '/tienda');
        router.refresh();
        return;
      }

      setPendienteAprobacion(true);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#FFFDFE] text-[#1B1718]">
      <div className="h-[3px] w-full bg-[#F4B6CE] shrink-0" aria-hidden="true" />
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-2">
        {/* Mitad izquierda fotográfica con marco rubor #FCEBF2 */}
        <div className="hidden lg:flex flex-col justify-between bg-[#FCEBF2] p-8 xl:p-12 border-r border-[#F2DCE6]">
          <div className="relative flex-1 rounded-[18px] overflow-hidden bg-[#FFF4F8] border border-[#E9C1D3]">
            <img
              src="/tienda/productos/poncho-shark-60x60-6514-2.webp"
              alt="Colección verano Mibi en la playa"
              loading="eager"
              fetchPriority="high"
              className="mibi-hero-settle absolute inset-0 w-full h-full object-cover object-[50%_58%]"
            />
          </div>
          <p className="mt-4 text-[12px] font-medium text-[#4E4348]">
            Los diseños más seguros y más lindos para sus primeras experiencias en el agua.
          </p>
        </div>

        {/* Mitad derecha */}
        <div className="flex flex-col justify-between px-6 sm:px-12 lg:px-14 xl:px-20 py-6 lg:py-8 bg-[#FFFDFE]">
          <div>
            <img src="/mibi-logo-pink.png" alt="Mibi" className="h-[22px] w-auto" />
          </div>

          <div className="w-full max-w-[540px] mx-auto lg:mx-0 my-auto py-4">
            {!valida ? (
              <div className="space-y-4">
                <h1 className="mibi-display text-[36px] font-medium leading-[1.06] text-[#1B1718]">
                  Enlace no vigente
                </h1>
                <p className="text-[14px] font-normal text-[#4E4348] leading-[1.6]">
                  Este enlace privado de invitación fue renovado o desactivado. Solicitá el enlace
                  actual con nuestro equipo comercial o ingresá si ya tenés cuenta.
                </p>
                <div className="pt-4 flex flex-wrap items-center gap-6 text-[13px]">
                  <Link
                    href="/tienda/ingresar"
                    className="mibi-btn-pink-sweep h-11 px-7 rounded-full inline-flex items-center justify-center"
                  >
                    <span>Ir al ingreso</span>
                  </Link>
                  <a
                    href={waUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[#1B1718] font-semibold underline underline-offset-4 hover:text-[#4E4348]"
                  >
                    WhatsApp
                  </a>
                </div>
              </div>
            ) : pendienteAprobacion ? (
              <div className="space-y-4">
                <h1 className="mibi-display text-[36px] font-medium leading-[1.06] text-[#1B1718]">
                  Solicitud registrada
                </h1>
                <p className="text-[14px] font-normal text-[#4E4348] leading-[1.6]">
                  Recibimos los datos comerciales de {nombreFantasia}. Nuestro equipo habilitará tu
                  acceso mayorista a la brevedad y te avisará por WhatsApp.
                </p>
                <div className="pt-2">
                  <Link
                    href="/tienda/ingresar"
                    className="text-[13px] font-semibold text-[#1B1718] underline underline-offset-4"
                  >
                    Ir al ingreso
                  </Link>
                </div>
              </div>
            ) : (
              <>
                <h1 className="mibi-display text-[34px] sm:text-[40px] font-medium leading-[1.06] text-[#1B1718]">
                  Alta de comercio
                </h1>
                <p className="mt-2 text-[14px] font-normal text-[#4E4348] leading-[1.6]">
                  Portal exclusivo para comercios · Colección verano 26/27. Completá los datos
                  fiscales y de despacho para ingresar.
                </p>

                <form noValidate onSubmit={handleSubmit} className="mt-5 space-y-4">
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

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3">
                    <div>
                      <label
                        htmlFor="mibi-inv-razon"
                        className="block text-[12px] font-semibold text-[#4E4348] mb-1"
                      >
                        Razón social *
                      </label>
                      <input
                        id="mibi-inv-razon"
                        type="text"
                        autoComplete="organization"
                        required
                        aria-invalid={Boolean(fieldErrors.razonSocial)}
                        aria-describedby={fieldErrors.razonSocial ? 'err-razonSocial' : undefined}
                        value={razonSocial}
                        onChange={(e) => {
                          clearFieldError('razonSocial');
                          setRazonSocial(e.target.value);
                        }}
                        placeholder="Indumentaria Patagonia S.R.L."
                        className="w-full h-10 px-3.5 rounded-[10px] bg-[#FFFDFE] border border-[#E5C8D6] focus:border-[#1B1718] text-[13px] text-[#1B1718] placeholder:text-[#76686F] focus:outline-none"
                      />
                      {fieldErrors.razonSocial && (
                        <p id="err-razonSocial" role="alert" className="mt-1 text-[11px] text-[#991B1B]">
                          {fieldErrors.razonSocial}
                        </p>
                      )}
                    </div>

                    <div>
                      <label
                        htmlFor="mibi-inv-fantasia"
                        className="block text-[12px] font-semibold text-[#4E4348] mb-1"
                      >
                        Nombre de fantasía *
                      </label>
                      <input
                        id="mibi-inv-fantasia"
                        type="text"
                        autoComplete="organization"
                        required
                        aria-invalid={Boolean(fieldErrors.nombreFantasia)}
                        aria-describedby={fieldErrors.nombreFantasia ? 'err-nombreFantasia' : undefined}
                        value={nombreFantasia}
                        onChange={(e) => {
                          clearFieldError('nombreFantasia');
                          setNombreFantasia(e.target.value);
                        }}
                        placeholder="Pequeños Exploradores"
                        className="w-full h-10 px-3.5 rounded-[10px] bg-[#FFFDFE] border border-[#E5C8D6] focus:border-[#1B1718] text-[13px] text-[#1B1718] placeholder:text-[#76686F] focus:outline-none"
                      />
                      {fieldErrors.nombreFantasia && (
                        <p id="err-nombreFantasia" role="alert" className="mt-1 text-[11px] text-[#991B1B]">
                          {fieldErrors.nombreFantasia}
                        </p>
                      )}
                    </div>

                    <div>
                      <label
                        htmlFor="mibi-inv-cuit"
                        className="block text-[12px] font-semibold text-[#4E4348] mb-1"
                      >
                        CUIT *
                      </label>
                      <input
                        id="mibi-inv-cuit"
                        type="text"
                        inputMode="numeric"
                        required
                        aria-invalid={Boolean(fieldErrors.cuit) || cuitValido === false}
                        aria-describedby={fieldErrors.cuit ? 'err-cuit' : undefined}
                        value={cuitRaw}
                        onChange={(e) => handleCuitChange(e.target.value)}
                        placeholder="30-71234567-9"
                        className="w-full h-10 px-3.5 rounded-[10px] bg-[#FFFDFE] border border-[#E5C8D6] focus:border-[#1B1718] text-[13px] text-[#1B1718] placeholder:text-[#76686F] mibi-tabular focus:outline-none"
                      />
                      {fieldErrors.cuit ? (
                        <p id="err-cuit" role="alert" className="mt-1 text-[11px] text-[#991B1B]">
                          {fieldErrors.cuit}
                        </p>
                      ) : cuitValido === false ? (
                        <p id="err-cuit" role="alert" className="mt-1 text-[11px] text-[#991B1B]">
                          Dígito verificador inválido.
                        </p>
                      ) : null}
                      {cuitValido === true && !fieldErrors.cuit && (
                        <p className="mt-1 text-[11px] text-[#14532D]">CUIT válido.</p>
                      )}
                    </div>

                    <div>
                      <span className="block text-[12px] font-semibold text-[#4E4348] mb-1">
                        Condición IVA *
                      </span>
                      <HoverDropdown
                        variant="field"
                        align="left"
                        ariaLabel="Condición IVA"
                        options={CONDICION_IVA_OPTIONS}
                        value={condicionIva}
                        onSelect={(v) => setCondicionIva(v as CondicionIvaCliente)}
                        panelWidthClass="w-full"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="mibi-inv-email"
                        className="block text-[12px] font-semibold text-[#4E4348] mb-1"
                      >
                        Email *
                      </label>
                      <input
                        id="mibi-inv-email"
                        type="email"
                        required
                        autoComplete="email"
                        aria-invalid={Boolean(fieldErrors.email)}
                        aria-describedby={fieldErrors.email ? 'err-email' : undefined}
                        value={email}
                        onChange={(e) => {
                          clearFieldError('email');
                          setEmail(e.target.value);
                        }}
                        placeholder="compras@tucomercio.com.ar"
                        className="w-full h-10 px-3.5 rounded-[10px] bg-[#FFFDFE] border border-[#E5C8D6] focus:border-[#1B1718] text-[13px] text-[#1B1718] placeholder:text-[#76686F] focus:outline-none"
                      />
                      {fieldErrors.email && (
                        <p id="err-email" role="alert" className="mt-1 text-[11px] text-[#991B1B]">
                          {fieldErrors.email}
                        </p>
                      )}
                    </div>

                    <div>
                      <label
                        htmlFor="mibi-inv-pass"
                        className="block text-[12px] font-semibold text-[#4E4348] mb-1"
                      >
                        Contraseña *
                      </label>
                      <div className="relative">
                        <input
                          id="mibi-inv-pass"
                          type={showPassword ? 'text' : 'password'}
                          required
                          minLength={8}
                          autoComplete="new-password"
                          aria-invalid={Boolean(fieldErrors.password)}
                          aria-describedby={fieldErrors.password ? 'err-password' : undefined}
                          value={password}
                          onChange={(e) => {
                            clearFieldError('password');
                            setPassword(e.target.value);
                          }}
                          placeholder="Mínimo 8 caracteres"
                          className="w-full h-10 pl-3.5 pr-16 rounded-[10px] bg-[#FFFDFE] border border-[#E5C8D6] focus:border-[#1B1718] text-[13px] text-[#1B1718] placeholder:text-[#76686F] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          className="absolute right-3 top-0 h-10 inline-flex items-center text-[11px] font-medium text-[#76686F] hover:text-[#1B1718]"
                        >
                          {showPassword ? 'Ocultar' : 'Mostrar'}
                        </button>
                      </div>
                      {fieldErrors.password && (
                        <p id="err-password" role="alert" className="mt-1 text-[11px] text-[#991B1B]">
                          {fieldErrors.password}
                        </p>
                      )}
                    </div>

                    <div>
                      <label
                        htmlFor="mibi-inv-pass-confirm"
                        className="block text-[12px] font-semibold text-[#4E4348] mb-1"
                      >
                        Confirmar contraseña *
                      </label>
                      <input
                        id="mibi-inv-pass-confirm"
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={8}
                        autoComplete="new-password"
                        aria-invalid={
                          Boolean(fieldErrors.confirmPassword) ||
                          (confirmPassword.length > 0 && confirmPassword !== password)
                        }
                        aria-describedby={
                          fieldErrors.confirmPassword ||
                          (confirmPassword.length > 0 && confirmPassword !== password)
                            ? 'err-confirmPassword'
                            : undefined
                        }
                        value={confirmPassword}
                        onChange={(e) => {
                          clearFieldError('confirmPassword');
                          setConfirmPassword(e.target.value);
                        }}
                        placeholder="Repetí la contraseña"
                        className="w-full h-10 px-3.5 rounded-[10px] bg-[#FFFDFE] border border-[#E5C8D6] focus:border-[#1B1718] text-[13px] text-[#1B1718] placeholder:text-[#76686F] focus:outline-none"
                      />
                      {fieldErrors.confirmPassword ? (
                        <p id="err-confirmPassword" role="alert" className="mt-1 text-[11px] text-[#991B1B]">
                          {fieldErrors.confirmPassword}
                        </p>
                      ) : (
                        confirmPassword.length > 0 &&
                        confirmPassword !== password && (
                          <p id="err-confirmPassword" role="alert" className="mt-1 text-[11px] text-[#991B1B]">
                            Las contraseñas no coinciden.
                          </p>
                        )
                      )}
                    </div>

                    <div>
                      <label
                        htmlFor="mibi-inv-whatsapp"
                        className="block text-[12px] font-semibold text-[#4E4348] mb-1"
                      >
                        WhatsApp *
                      </label>
                      <input
                        id="mibi-inv-whatsapp"
                        type="tel"
                        autoComplete="tel"
                        required
                        aria-invalid={Boolean(fieldErrors.whatsapp)}
                        aria-describedby={fieldErrors.whatsapp ? 'err-whatsapp' : undefined}
                        value={whatsapp}
                        onChange={(e) => {
                          clearFieldError('whatsapp');
                          setWhatsapp(e.target.value);
                        }}
                        placeholder="11 5555-4444"
                        className="w-full h-10 px-3.5 rounded-[10px] bg-[#FFFDFE] border border-[#E5C8D6] focus:border-[#1B1718] text-[13px] text-[#1B1718] placeholder:text-[#76686F] mibi-tabular focus:outline-none"
                      />
                      {fieldErrors.whatsapp && (
                        <p id="err-whatsapp" role="alert" className="mt-1 text-[11px] text-[#991B1B]">
                          {fieldErrors.whatsapp}
                        </p>
                      )}
                    </div>

                    <div>
                      <label
                        htmlFor="mibi-inv-transporte"
                        className="block text-[12px] font-semibold text-[#4E4348] mb-1"
                      >
                        Transporte habitual
                      </label>
                      <input
                        id="mibi-inv-transporte"
                        type="text"
                        autoComplete="off"
                        list="mibi-transportes-list"
                        value={transporteHabitual}
                        onChange={(e) => setTransporteHabitual(e.target.value)}
                        placeholder="Andreani, Vía Cargo..."
                        className="w-full h-10 px-3.5 rounded-[10px] bg-[#FFFDFE] border border-[#E5C8D6] focus:border-[#1B1718] text-[13px] text-[#1B1718] placeholder:text-[#76686F] focus:outline-none"
                      />
                      <datalist id="mibi-transportes-list">
                        {TRANSPORTES_SUGERIDOS.map((tr) => (
                          <option key={tr} value={tr} />
                        ))}
                      </datalist>
                    </div>

                    <div>
                      <label
                        htmlFor="mibi-inv-dom-entrega"
                        className="block text-[12px] font-semibold text-[#4E4348] mb-1"
                      >
                        Domicilio de entrega *
                      </label>
                      <input
                        id="mibi-inv-dom-entrega"
                        type="text"
                        autoComplete="street-address"
                        required
                        aria-invalid={Boolean(fieldErrors.domicilioEntrega)}
                        aria-describedby={
                          fieldErrors.domicilioEntrega ? 'err-domicilioEntrega' : undefined
                        }
                        value={domicilioEntrega}
                        onChange={(e) => {
                          clearFieldError('domicilioEntrega');
                          setDomicilioEntrega(e.target.value);
                        }}
                        placeholder="Calle, altura, piso / depósito"
                        className="w-full h-10 px-3.5 rounded-[10px] bg-[#FFFDFE] border border-[#E5C8D6] focus:border-[#1B1718] text-[13px] text-[#1B1718] placeholder:text-[#76686F] focus:outline-none"
                      />
                      {fieldErrors.domicilioEntrega && (
                        <p
                          id="err-domicilioEntrega"
                          role="alert"
                          className="mt-1 text-[11px] text-[#991B1B]"
                        >
                          {fieldErrors.domicilioEntrega}
                        </p>
                      )}
                    </div>

                    <div>
                      <label
                        htmlFor="mibi-inv-dom-fiscal"
                        className="block text-[12px] font-semibold text-[#4E4348] mb-1"
                      >
                        Domicilio fiscal (opcional)
                      </label>
                      <input
                        id="mibi-inv-dom-fiscal"
                        type="text"
                        autoComplete="street-address"
                        value={domicilioFiscal}
                        onChange={(e) => setDomicilioFiscal(e.target.value)}
                        placeholder="Si difiere del de entrega"
                        className="w-full h-10 px-3.5 rounded-[10px] bg-[#FFFDFE] border border-[#E5C8D6] focus:border-[#1B1718] text-[13px] text-[#1B1718] placeholder:text-[#76686F] focus:outline-none"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="mibi-inv-localidad"
                        className="block text-[12px] font-semibold text-[#4E4348] mb-1"
                      >
                        Localidad *
                      </label>
                      <input
                        id="mibi-inv-localidad"
                        type="text"
                        autoComplete="address-level2"
                        required
                        aria-invalid={Boolean(fieldErrors.localidad)}
                        aria-describedby={fieldErrors.localidad ? 'err-localidad' : undefined}
                        value={localidad}
                        onChange={(e) => {
                          clearFieldError('localidad');
                          setLocalidad(e.target.value);
                        }}
                        placeholder="Bariloche"
                        className="w-full h-10 px-3.5 rounded-[10px] bg-[#FFFDFE] border border-[#E5C8D6] focus:border-[#1B1718] text-[13px] text-[#1B1718] placeholder:text-[#76686F] focus:outline-none"
                      />
                      {fieldErrors.localidad && (
                        <p id="err-localidad" role="alert" className="mt-1 text-[11px] text-[#991B1B]">
                          {fieldErrors.localidad}
                        </p>
                      )}
                    </div>

                    <div>
                      <label
                        htmlFor="mibi-inv-provincia"
                        className="block text-[12px] font-semibold text-[#4E4348] mb-1"
                      >
                        Provincia *
                      </label>
                      <input
                        id="mibi-inv-provincia"
                        type="text"
                        autoComplete="address-level1"
                        required
                        aria-invalid={Boolean(fieldErrors.provincia)}
                        aria-describedby={fieldErrors.provincia ? 'err-provincia' : undefined}
                        value={provincia}
                        onChange={(e) => {
                          clearFieldError('provincia');
                          setProvincia(e.target.value);
                        }}
                        placeholder="Río Negro"
                        className="w-full h-10 px-3.5 rounded-[10px] bg-[#FFFDFE] border border-[#E5C8D6] focus:border-[#1B1718] text-[13px] text-[#1B1718] placeholder:text-[#76686F] focus:outline-none"
                      />
                      {fieldErrors.provincia && (
                        <p id="err-provincia" role="alert" className="mt-1 text-[11px] text-[#991B1B]">
                          {fieldErrors.provincia}
                        </p>
                      )}
                    </div>
                  </div>

                  {errorMsg && (
                    <div
                      role="alert"
                      className="p-3.5 rounded-[10px] bg-[#FDF5F5] border border-[#F2DCE6] text-[13px] text-[#991B1B]"
                    >
                      {errorMsg}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="mibi-btn-pink-sweep w-full h-12 rounded-full text-[13px] tracking-[0.04em]"
                  >
                    <span>{submitting ? 'Creando cuenta...' : 'Crear cuenta e ingresar'}</span>
                  </button>
                </form>
              </>
            )}
          </div>

          <div className="pt-4 border-t border-[#F2DCE6] text-[13px] text-[#4E4348]">
            <span>¿Ya tenés cuenta? </span>
            <Link
              href="/tienda/ingresar"
              className="text-[#1B1718] font-semibold underline underline-offset-4 hover:text-[#4E4348]"
            >
              Ingresar
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
