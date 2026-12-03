export default function TiendaLoading() {
  return (
    <div className="min-h-screen bg-white text-[#111113] flex flex-col">
      <div className="h-[28px] bg-[#F4B6CE]" />
      <div className="h-16 px-6 border-b border-[#EAE7E3] flex items-center justify-between">
        <div className="h-5 w-24 rounded-[3px] bg-[#FDF2F7]" />
        <div className="h-9 w-40 rounded-[3px] bg-[#FDF2F7]" />
      </div>
      <div className="max-w-[1360px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-6">
        {Array.from({ length: 8 }).map((_, idx) => (
          <div key={idx} className="space-y-3">
            <div className="aspect-[4/5] rounded-[4px] bg-[#FBF9F7] border border-[#EAE7E3]" />
            <div className="h-3.5 w-1/3 rounded-[3px] bg-[#FDF2F7]" />
            <div className="h-4 w-3/4 rounded-[3px] bg-[#FBF9F7]" />
          </div>
        ))}
      </div>
    </div>
  );
}
