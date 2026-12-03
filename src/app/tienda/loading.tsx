export default function TiendaLoading() {
  return (
    <div className="min-h-screen bg-white text-[#111111] flex flex-col">
      <div className="h-14 border-b border-[#E6E6E6] px-6 lg:px-10 flex items-center justify-between">
        <div className="h-3 w-40 bg-[#F7F6F4]" />
        <div className="h-5 w-16 bg-[#F7F6F4]" />
        <div className="h-3 w-36 bg-[#F7F6F4]" />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-0 w-full">
        <div className="h-[56vh] min-h-[380px] max-h-[520px] md:h-[72vh] md:min-h-[500px] md:max-h-[760px] bg-[#F7F6F4]" />
        <div className="hidden md:block md:h-[72vh] md:min-h-[500px] md:max-h-[760px] bg-[#F0F0F0]" />
      </div>

      <div className="border-b border-[#E6E6E6] bg-white">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 py-9 md:py-14 flex flex-col md:flex-row md:items-end md:justify-between gap-6">
          <div className="h-12 w-72 bg-[#F7F6F4]" />
          <div className="h-10 w-64 bg-[#F7F6F4]" />
        </div>
      </div>

      <div className="h-12 border-b border-[#E6E6E6] bg-white" />

      <div className="max-w-[1440px] w-full mx-auto px-4 sm:px-6 lg:px-10 py-10 md:py-14 grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-x-3 gap-y-11 md:gap-x-5 md:gap-y-16">
        {Array.from({ length: 8 }).map((_, idx) => (
          <div key={idx} className="space-y-3">
            <div className="aspect-[4/5] bg-[#F7F6F4]" />
            <div className="h-3.5 w-3/4 bg-[#F7F6F4]" />
            <div className="h-3 w-1/3 bg-[#F7F6F4]" />
          </div>
        ))}
      </div>
    </div>
  );
}
