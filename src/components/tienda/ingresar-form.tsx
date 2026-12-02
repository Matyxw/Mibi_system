'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, Eye, EyeOff } from 'lucide-react';
import { buildWhatsappCommercialUrl, requestTiendaData } from '@/lib/tienda-client';
import { MibiBlushPattern, MibiFlowWave } from './mibi-art';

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
    <div className="relative overflow-hidden bg-white">
      {/* Velo suave rosado y onditas en fondo */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[420px] rounded-b-[48px] bg-[#FDF5F8]/75"
      />
      <div className="relative max-w-[1120px] mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-14">
        <div className="mibi-fade-up grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          {/* Columna izquierda aérea con foto orgánica y logo */}
          <div className="relative lg:col-span-6 rounded-[28px] bg-[#FDF5F8] p-6 sm:p-8 space-y-5 overflow-hidden shadow-[0_18px_40px_-16px_rgba(234,176,200,0.55)]">
            <div className="absolute inset-0 opacity-30 pointer-events-none">
              <MibiBlushPattern idPrefix="mibi-login-waves" />
            </div>

            <div className="relative space-y-2.5">
              <img src="/mibi-logo-pink.png" alt="MIBI Kids" className="h-7 w-auto" />
              <p className="mibi-eyebrow text-[#52525B]">MIBI Kids Argentina · Canal B2B</p>
              <h2 className="text-[22px] sm:text-[26px] font-bold mibi-display-title text-[#18181B]">
                Indumentaria de agua y verano con diseño propio
              </h2>
            </div>

            <div className="relative rounded-[24px] bg-white aspect-[820/760] sm:aspect-[4/3] overflow-hidden shadow-[0_12px_28px_-12px_rgba(24,24,27,0.14)]">
              <img
                src="/tienda/banners/hero-mobile-1.webp"
                alt="Colección mayorista MIBI Kids"
                className="w-full h-full object-cover"
              />
            </div>

            <p className="relative text-[13px] text-[#52525B] leading-relaxed">
              Precios netos de fábrica, bonificaciones comerciales por cliente y stock real por
              talle sincronizado desde Belgrano, CABA.
            </p>
          </div>

          {/* Columna derecha luminosa sin cajas pesadas */}
          <div className="lg:col-span-6 p-2 sm:p-6">
            <div className="max-w-[410px] w-full mx-auto space-y-6">
              <div className="space-y-1.5">
                <p className="mibi-eyebrow text-[#EAB0C8]">Acceso exclusivo comercios adheridos</p>
                <h1 className="text-[26px] sm:text-[30px] font-bold mibi-display-title text-[#18181B]">
                  Ingresar a tu cuenta
                </h1>
                <p className="text-[13px] text-[#52525B]">
                  Ingresá con el email comercial o CUIT vinculado a tu local.
                </p>
              </div>

              <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <label
                    htmlFor="mibi-login-id"
                    className="block text-[12px] font-semibold text-[#18181B] mb-1.5"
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
                    className="mibi-input"
                  />
                </div>

                <div>
                  <label
                    htmlFor="mibi-login-pass"
                    className="block text-[12px] font-semibold text-[#18181B] mb-1.5"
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
                      className="mibi-input pr-11"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                      className="absolute right-1 top-0 h-11 w-11 inline-flex items-center justify-center text-[#71717A] hover:text-[#18181B]"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {errorMsg && (
                  <div
                    role="alert"
                    className="p-3 rounded-2xl bg-[#FEE2E2] text-[12px] font-medium text-[#B91C1C]"
                  >
                    {errorMsg}
                  </div>
                )}

                <button type="submit" disabled={loading} className="mibi-btn-primary w-full">
                  <span>{loading ? 'Validando acceso...' : 'Ingresar al catálogo'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>

              <div className="pt-5 border-t border-[rgba(234,176,200,0.3)] space-y-2">
                <p className="text-[12px] text-[#52525B] leading-relaxed">
                  Nuestro portal mayorista es privado para comercios adheridos. Si todavía no contás
                  con tu enlace privado de alta comercial, podés solicitarlo por WhatsApp.
                </p>
                <a
                  href={waUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-[12px] font-bold text-[#18181B] underline decoration-[#EAB0C8] decoration-2 underline-offset-4 hover:text-[#52525B]"
                >
                  Solicitar enlace privado por WhatsApp
                  <ArrowRight className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>
          </div>
        </div>
      </div>
      <MibiFlowWave topColor="#FFFFFF" bottomColor="#FFFFFF" backColor="rgba(234, 176, 200, 0.2)" />
    </div>
  );
}
