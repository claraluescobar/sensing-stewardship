type LoadingVeilProps = {
  loading: boolean;
  leaving: boolean;
};

export default function LoadingVeil({
  loading,
  leaving,
}: LoadingVeilProps) {
  return (
    <>
      <div
        className={`veil loading-veil ${loading ? "" : "is-hidden"}`}
        aria-hidden={!loading}
      >
        <div className="loading-inner">
          <span className="loading-kicker">Sensing Stewardship</span>
          <span className="loading-text">
            Calibrating planetary observatory
          </span>
          <span className="loading-line" aria-hidden="true" />
        </div>
      </div>

      <div
        className={`veil fade-veil ${leaving ? "is-active" : ""}`}
        aria-hidden="true"
      />
    </>
  );
}
