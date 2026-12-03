export default function TiendaLoading() {
  return (
    <div
      className="mibi-delayed-loading min-h-screen bg-[#FFFEFC] text-[#1B1718] flex flex-col"
      aria-busy="true"
      aria-label="Cargando colección Mibi"
    >
      <div className="h-[3px] w-full bg-[#F4B6CE]" />
      <div className="h-14 border-b border-[#EBE4DD] px-6 lg:px-10 flex items-center justify-between">
        <div className="h-3 w-40 rounded-[4px] bg-[#FAF6F0]" />
        <div className="h-5 w-16 rounded-[4px] bg-[#FAF6F0]" />
        <div className="h-3 w-36 rounded-[4px] bg-[#FAF6F0]" />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-0 w-full">
        <div className="h-[56vh] min-h-[380px] max-h-[520px] md:h-[72vh] md:min-h-[500px] md:max-h-[760px] bg-[#FAF6F0]" />
        <div className="hidden md:block md:h-[72vh] md:min-h-[500px] md:max-h-[760px] bg-[#FDF3F7]" />
      </div>

      <div className="border-b border-[#F0D6E1] bg-[#FDF3F7]">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 py-9 md:py-12 flex flex-col md:flex-row md:items-end md:justify-between gap-6">
          <div className="h-12 w-72 rounded-[4px] bg-[#FFFEFC]" />
          <div className="h-10 w-64 rounded-[4px] bg-[#FFFEFC]" />
        </div>
      </div>

      <div className="h-12 border-b border-[#EBE4DD] bg-[#FFFEFC]" />

      <div className="max-w-[1440px] w-full mx-auto px-4 sm:px-6 lg:px-10 py-10 md:py-14 grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-x-3 gap-y-11 md:gap-x-5 md:gap-y-16">
        {Array.from({ length: 8 }).map((_, idx) => (
          <div key={idx} className="space-y-3">
            <div className="aspect-[4/5] rounded-[4px] bg-[#FAF6F0]" />
            <div className="h-3.5 w-3/4 rounded-[4px] bg-[#FAF6F0]" />
            <div className="h-3 w-1/3 rounded-[4px] bg-[#FAF6F0]" />
          </div>
        ))}
      </div>
    </div>
  );
}
