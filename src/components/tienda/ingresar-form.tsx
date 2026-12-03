'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { buildWhatsappCommercialUrl, requestTiendaData } from '@/lib/tienda-client';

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
    'Hola Mibi, quiero solicitar el enlace privado de acceso mayorista.'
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
      setErrorMsg(res.error ?? 'Verificá tu email o CUIT y contraseña e intentá nuevamente.');
      setLoading(false);
      return;
    }

    router.push('/tienda');
    router.refresh();
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#FFFEFC] text-[#1B1718]">
      <div className="h-[3px] w-full bg-[#F4B6CE] shrink-0" aria-hidden="true" />
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-2">
        {/* Mitad izquierda fotográfica a sangre completa */}
        <div className="hidden lg:block relative min-h-[calc(100vh-3px)] bg-[#FAF6F0] overflow-hidden">
          <img
            src="/tienda/productos/poncho-shark-60x60-6514-2.webp"
            alt="Colección verano Mibi en la playa"
            loading="eager"
            fetchPriority="high"
            className="mibi-hero-settle absolute inset-0 w-full h-full object-cover object-[50%_58%]"
          />
        </div>

        {/* Mitad derecha editorial solar */}
        <div className="flex flex-col justify-between px-6 sm:px-12 lg:px-16 xl:px-24 py-10 bg-[#FFFEFC]">
          <div>
            <img src="/mibi-logo-pink.png" alt="Mibi" className="h-[24px] w-auto" />
          </div>

          <div className="w-full max-w-[420px] mx-auto lg:mx-0 my-auto py-8">
            <h1 className="mibi-serif text-[34px] sm:text-[40px] font-light leading-[1.06] text-[#1B1718]">
              Acceso mayorista
            </h1>
            <p className="mt-2.5 text-[13px] font-normal text-[#544D50] leading-[1.6]">
              Portal exclusivo para comercios · Colección verano 26/27. Ingresá con tu cuenta para
              ver precios mayoristas, curvas y disponibilidad.
            </p>

            <form onSubmit={handleSubmit} className="mt-8 space-y-5">
              <div>
                <label
                  htmlFor="mibi-login-id"
                  className="block text-[11px] uppercase tracking-[0.08em] text-[#787073] mb-2"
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
                  className="w-full h-11 px-3.5 rounded-[4px] bg-[#FFFEFC] border border-[#D9D0C9] focus:border-[#1B1718] text-[13px] text-[#1B1718] placeholder:text-[#787073] mibi-tabular focus:outline-none transition-colors duration-200"
                />
              </div>

              <div>
                <label
                  htmlFor="mibi-login-pass"
                  className="block text-[11px] uppercase tracking-[0.08em] text-[#787073] mb-2"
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
                    className="w-full h-11 pl-3.5 pr-16 rounded-[4px] bg-[#FFFEFC] border border-[#D9D0C9] focus:border-[#1B1718] text-[13px] text-[#1B1718] placeholder:text-[#787073] focus:outline-none transition-colors duration-200"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-3 top-0 h-11 inline-flex items-center text-[11px] text-[#787073] hover:text-[#1B1718]"
                  >
                    {showPassword ? 'Ocultar' : 'Mostrar'}
                  </button>
                </div>
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  className="p-3 rounded-[4px] bg-[#FDF5F5] border border-[#EBE4DD] text-[12px] text-[#991B1B]"
                >
                  {errorMsg}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="mibi-btn-sweep mt-6 w-full h-12 rounded-[4px] text-[12px] uppercase tracking-[0.12em] font-normal"
              >
                <span>{loading ? 'Ingresando...' : 'Ingresar'}</span>
              </button>
            </form>
          </div>

          <div className="pt-8 border-t border-[#EBE4DD] text-[12px] text-[#787073]">
            <span>¿Sos comercio y todavía no tenés acceso? </span>
            <a
              href={waUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[#1B1718] underline underline-offset-4 hover:text-[#544D50]"
            >
              Pedí tu enlace privado por WhatsApp
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
