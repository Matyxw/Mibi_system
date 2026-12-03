'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, Eye, EyeOff } from 'lucide-react';
import { buildWhatsappCommercialUrl, requestTiendaData } from '@/lib/tienda-client';
import { MibiShowroomStamp } from './mibi-art';

interface IngresarFormProps {
  whatsappComercial: string;
}

export function IngresarForm({ whatsappComercial }: IngresarFormProps) {
  const router = useRouter();
  const [identificador, setIdentificador] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [loading, setLoading] = useState(false);

  const waUrl = buildWhatsappCommercialUrl(
    whatsappComercial,
    'Hola MIBI, quiero solicitar el enlace privado de acceso mayorista.'
  );

  const handleSubmit = async (ev: React.FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    if (loading) return;
    setErrorMsg('');
    setLoading(true);

    const res = await requestTiendaData('/api/tienda/auth/login', {
      method: 'POST',
      body: {
        identificador: identificador.trim(),
        password
      }
    });

    if (!res.ok) {
      setErrorMsg(res.error ?? 'Verificá tu email/CUIT y contraseña e intentá nuevamente.');
      setLoading(false);
      return;
    }

    router.push('/tienda');
    router.refresh();
  };

  return (
    <div className="bg-white">
      <div className="max-w-[1160px] mx-auto px-4 sm:px-6 lg:px-8 py-10 lg:py-16">
        <div className="sr-fade-up grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          {/* Columna izquierda: Private Showroom Invitation */}
          <div className="lg:col-span-6 rounded-[4px] border border-[#F0D4E0] border-l-[4px] border-l-[#F4B6CE] bg-[#FDF2F7] p-6 sm:p-8 space-y-5">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <img src="/mibi-logo-pink.png" alt="MIBI Kids" className="h-7 w-auto" />
              <MibiShowroomStamp label="PRIVATE SHOWROOM · B2B" />
            </div>

            <div className="space-y-1.5">
              <p className="sr-eyebrow text-[#46464D]">MIBI Kids Argentina · Belgrano, CABA</p>
              <h2 className="text-[22px] sm:text-[26px] font-medium sr-display-title text-[#111113]">
                Indumentaria de agua y verano con diseño propio
              </h2>
            </div>

            <div className="rounded-[4px] border border-[#EAE7E3] bg-white aspect-[4/3] overflow-hidden">
              <img
                src="/tienda/productos/chaleco-bug-flotacion-retirable-6540-6568-3.webp"
                alt="Showroom mayorista MIBI Kids"
                className="w-full h-full object-cover object-center"
              />
            </div>

            <p className="text-[13px] text-[#46464D] leading-relaxed">
              Lista neta de fábrica, bonificaciones comerciales por comercio y stock real por talle
              sincronizado en tiempo real.
            </p>
          </div>

          {/* Columna derecha: Formulario arquitectónico sin botón público de registro */}
          <div className="lg:col-span-6 p-2 sm:p-6">
            <div className="max-w-[420px] w-full mx-auto space-y-6">
              <div className="space-y-1.5 pb-4 border-b border-[#EAE7E3]">
                <p className="sr-eyebrow text-[#46464D]">Acceso exclusivo comercios adheridos</p>
                <h1 className="text-[26px] sm:text-[30px] font-medium sr-display-title text-[#111113]">
                  Ingresar al Showroom
                </h1>
                <p className="text-[13px] text-[#46464D]">
                  Ingresá con el email comercial o CUIT vinculado a tu local.
                </p>
              </div>

              <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <label
                    htmlFor="mibi-login-id"
                    className="block sr-mono text-[11px] uppercase tracking-[0.06em] font-semibold text-[#111113] mb-1.5"
                  >
                    Email comercial o CUIT
                  </label>
                  <input
                    id="mibi-login-id"
                    type="text"
                    autoComplete="username"
                    required
                    value={identificador}
                    onChange={(e) => setIdentificador(e.target.value)}
                    placeholder="compras@tucomercio.com.ar o 30-..."
                    className="sr-input sr-mono"
                  />
                </div>

                <div>
                  <label
                    htmlFor="mibi-login-pass"
                    className="block sr-mono text-[11px] uppercase tracking-[0.06em] font-semibold text-[#111113] mb-1.5"
                  >
                    Contraseña
                  </label>
                  <div className="relative">
                    <input
                      id="mibi-login-pass"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Tu contraseña mayorista"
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

                {errorMsg && (
                  <div
                    role="alert"
                    className="p-3 rounded-[3px] border border-[#FECACA] bg-[#FEE2E2] text-[12px] font-medium text-[#991B1B]"
                  >
                    {errorMsg}
                  </div>
                )}

                <button type="submit" disabled={loading} className="sr-btn-pink w-full">
                  <span>{loading ? 'Validando acceso...' : 'Ingresar al catálogo'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>

              <div className="pt-5 border-t border-[#EAE7E3] space-y-2">
                <p className="text-[12px] text-[#46464D] leading-relaxed">
                  Nuestro portal mayorista opera exclusivamente por invitación privada. Si todavía no
                  contás con tu enlace de alta comercial, solicitalo por WhatsApp.
                </p>
                <a
                  href={waUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#111113] underline decoration-[#F4B6CE] decoration-2 underline-offset-4 hover:text-[#46464D]"
                >
                  <span>Solicitar enlace privado por WhatsApp</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
