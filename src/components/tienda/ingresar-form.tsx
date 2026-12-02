'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, Eye, EyeOff } from 'lucide-react';
import { buildWhatsappCommercialUrl, requestTiendaData } from '@/lib/tienda-client';
import { MibiBlushPattern } from './mibi-art';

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
    <div className="max-w-[1120px] mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-14">
      <div className="mibi-fade-up grid grid-cols-1 lg:grid-cols-12 rounded-2xl border-[1.5px] border-[#F1DCE5] bg-white overflow-hidden shadow-[0_14px_34px_-14px_rgba(234,176,200,0.55)]">
        {/* Columna izquierda: identidad cálida MIBI */}
        <div className="relative lg:col-span-6 bg-[#FCEBF2] border-b lg:border-b-0 lg:border-r border-[#F1DCE5] flex flex-col justify-between p-6 sm:p-8 overflow-hidden">
          <div className="absolute inset-0 opacity-35 pointer-events-none">
            <MibiBlushPattern idPrefix="mibi-login-waves" />
          </div>

          <div className="relative space-y-3">
            <img src="/mibi-logo-pink.png" alt="MIBI Kids" className="h-7 w-auto" />
            <p className="mibi-eyebrow text-[#8E2F5A]">MIBI Kids Argentina · Canal B2B</p>
            <h2 className="text-[22px] sm:text-[26px] font-bold mibi-display-title text-[#1F181B]">
              Bienvenida a nuestra tienda mayorista de indumentaria de agua y verano
            </h2>
          </div>

          <div className="relative my-6 rounded-2xl border-2 border-white bg-[#FAF5F7] aspect-[820/760] sm:aspect-[4/3] overflow-hidden shadow-[0_8px_22px_-8px_rgba(31,24,27,0.14)]">
            <img
              src="/tienda/banners/hero-mobile-1.webp"
              alt="Colección mayorista MIBI Kids"
              className="w-full h-full object-cover"
            />
          </div>

          <p className="relative text-[13px] text-[#4A3E44] leading-relaxed">
            Precios netos de fábrica, bonificaciones asignadas a tu comercio y stock real por talle
            sincronizado desde Belgrano, CABA.
          </p>
        </div>

        {/* Columna derecha: formulario */}
        <div className="lg:col-span-6 p-6 sm:p-10 flex flex-col justify-center bg-[#FFFDFE]">
          <div className="max-w-[400px] w-full mx-auto space-y-6">
            <div className="space-y-1.5">
              <p className="mibi-eyebrow text-[#8E2F5A]">Acceso exclusivo comercios adheridos</p>
              <h1 className="text-[24px] font-bold mibi-display-title text-[#1F181B]">
                Ingresar a tu cuenta
              </h1>
              <p className="text-[13px] text-[#4A3E44]">
                Ingresá con el email comercial o CUIT vinculado a tu local.
              </p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="mibi-login-id"
                  className="block text-[12px] font-semibold text-[#1F181B] mb-1.5"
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
                  className="block text-[12px] font-semibold text-[#1F181B] mb-1.5"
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
                    className="absolute right-0 top-0 h-11 w-11 inline-flex items-center justify-center text-[#76676F] hover:text-[#8E2F5A]"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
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

              <button type="submit" disabled={loading} className="mibi-btn-primary w-full">
                <span>{loading ? 'Validando acceso...' : 'Ingresar al catálogo'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>

            <div className="pt-5 border-t border-[#F1DCE5] space-y-2">
              <p className="text-[12px] text-[#4A3E44] leading-relaxed">
                Nuestro portal mayorista es privado para comercios adheridos. Si todavía no contás
                con tu enlace privado de alta comercial, podés solicitarlo por WhatsApp.
              </p>
              <a
                href={waUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#8E2F5A] underline underline-offset-4 hover:text-[#1F181B]"
              >
                Solicitar enlace privado por WhatsApp
                <ArrowRight className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
