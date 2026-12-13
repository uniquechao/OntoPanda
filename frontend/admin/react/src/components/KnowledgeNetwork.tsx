export default function KnowledgeNetwork() {
  return <svg viewBox="0 0 560 335" role="img" aria-label="关联的企业知识对象">
          <g stroke="#5fbbae" strokeWidth="1.2" fill="none">
            <path d="M50 187 165 60 291 171 421 48 501 202 353 288 149 260Z M50 187 291 171 353 288 165 60 421 48 291 171 501 202 M149 260 291 171"/>
            <ellipse cx="290" cy="171" rx="268" ry="105" transform="rotate(-20 290 171)" opacity=".5" strokeDasharray="3 7"/>
            <circle cx="291" cy="171" r="63" opacity=".6"/><circle cx="291" cy="171" r="88" opacity=".25"/>
          </g>
          {[[50,187,8],[165,60,18],[421,48,10],[501,202,16],[353,288,12],[149,260,8],[291,171,35]].map(([x,y,r]) =>
            <g key={x}><circle cx={x} cy={y} r={r + 6} fill="#77dfc8" opacity=".15"/><circle cx={x} cy={y} r={r} fill="#9ce8d2"/><circle cx={x} cy={y} r={r * .47} fill="#12544f"/></g>)}
        </svg>;
}
