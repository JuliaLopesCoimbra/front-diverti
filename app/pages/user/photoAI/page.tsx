"use client";

import { useEffect, useRef, useState } from "react";
import {
  Box,
  Button,
  CircularProgress,
  Typography,
  Stack,
  Dialog,
  DialogContent,
  DialogActions,
  // Badge, // sistema de compra (carrinho) desativado
} from "@mui/material";
import CameraAltOutlinedIcon from "@mui/icons-material/CameraAltOutlined";
// import ShoppingCartOutlinedIcon from "@mui/icons-material/ShoppingCartOutlined"; // sistema de compra desativado
import ImageOutlinedIcon from "@mui/icons-material/ImageOutlined";
import DownloadIcon from "@mui/icons-material/Download";
import { useFeedCache } from "@/app/context/FeedCacheContext";
import { searchFace } from "@/app/services/ai/searchFaceService";
import { useToast } from "@/app/context/ToastContext";
import api from "@/app/services/auth/axiosConfig";
// import { useRouter } from "next/navigation"; // usado só para carrinho/roulette
type Stage = "intro" | "camera" | "results";

interface SearchResult {
  url: string;
  thumbUrl?: string;
  similarity?: number;
  label?: string;
  mediaType?: "image" | "video";
}

interface PhotoAIPageProps {
  eventId?: number;
}

function PhotoAIPage({ eventId: eventIdProp }: PhotoAIPageProps) {
  const eventId = eventIdProp ?? (typeof window !== "undefined" ? parseInt(localStorage.getItem("circuito_selectedEventId") ?? "0") || 0 : 0);
  const { getCache, setCache } = useFeedCache();
  const cacheKey = `photo-ai-results-event-${eventId}`;
  
  const [stage, setStage] = useState<Stage>("intro");
  const [isRequestingCamera, setIsRequestingCamera] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [searchMessage, setSearchMessage] = useState<string | null>(null);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [selectedPhoto, setSelectedPhoto] = useState<SearchResult | null>(null);
  const [cartModalOpen, setCartModalOpen] = useState(false);
  // const [cart, setCart] = useState<SearchResult[]>([]); // sistema de compra desativado
  const { showToast } = useToast();
  // const router = useRouter(); // usado só para carrinho/roulette

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const previousEventIdRef = useRef<number | null>(null);

  useEffect(() => {
    return () => stopCamera();
  }, []);

  useEffect(() => {
    const isEventChange = previousEventIdRef.current !== null && previousEventIdRef.current !== eventId;
    
    if (isEventChange) {
      setStage("intro");
      setResults([]);
      setSearchMessage(null);
      // setCart([]); // sistema de compra desativado
      setSelectedPhoto(null);
      setIsUploading(false);
      setCountdown(null);
      setCameraError(null);
      stopCamera();
      previousEventIdRef.current = eventId;
      return;
    }

    const cached = getCache(cacheKey);
    
    if (cached && cached.data.length > 0) {
      setResults(cached.data);
      setStage("results");
      
      const targetPosition = cached.scrollPosition;
      
      if ('scrollRestoration' in history) {
        history.scrollRestoration = 'manual';
      }
      
      let attempts = 0;
      const maxAttempts = 20;
      
      const attemptRestore = () => {
        attempts++;
        
        window.scrollTo({
          top: targetPosition,
          behavior: 'instant' as ScrollBehavior
        });
        
        const currentScroll = window.scrollY;
        const diff = Math.abs(currentScroll - targetPosition);
        
        if (diff >= 10 && attempts < maxAttempts) {
          requestAnimationFrame(attemptRestore);
        }
      };
      
      requestAnimationFrame(attemptRestore);
      
      [50, 100, 200, 400, 800, 1600].forEach(delay => {
        setTimeout(() => {
          window.scrollTo({
            top: targetPosition,
            behavior: 'instant' as ScrollBehavior
          });
        }, delay);
      });
    }

    previousEventIdRef.current = eventId;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId]);

  // ===== CACHE: Salvar scroll position quando em results =====
  const lastScrollPositionRef = useRef(0);
  
  useEffect(() => {
    if (stage !== "results" || results.length === 0) return;
    
    let throttleTimeout: NodeJS.Timeout | null = null;
    const THROTTLE_MS = 400; // Otimizado para performance
    
    const updateScrollPosition = () => {
      const currentScroll = window.scrollY || document.documentElement.scrollTop;
      lastScrollPositionRef.current = currentScroll;
      
      if (throttleTimeout) clearTimeout(throttleTimeout);
      
      throttleTimeout = setTimeout(() => {
        if (results.length > 0) {
          setCache(cacheKey, results, currentScroll);
        }
      }, THROTTLE_MS);
    };
    
    const handleScroll = () => {
      updateScrollPosition();
    };
    
    const handlePageHide = () => {
      if (results.length > 0) {
        const finalScroll = lastScrollPositionRef.current;
        setCache(cacheKey, results, finalScroll);
      }
    };
    
    const handleBeforeUnload = () => {
      if (results.length > 0) {
        const finalScroll = lastScrollPositionRef.current;
        setCache(cacheKey, results, finalScroll);
      }
    };
    
    const handleVisibilityChange = () => {
      if (document.hidden && results.length > 0) {
        const finalScroll = lastScrollPositionRef.current;
        setCache(cacheKey, results, finalScroll);
      }
    };
    
    const handleBlur = () => {
      if (results.length > 0) {
        const finalScroll = lastScrollPositionRef.current;
        setCache(cacheKey, results, finalScroll);
      }
    };
    
    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('beforeunload', handleBeforeUnload);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleBlur);
    
    return () => {
      if (throttleTimeout) clearTimeout(throttleTimeout);
      
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleBlur);
      
      if (results.length > 0) {
        const finalScroll = lastScrollPositionRef.current;
        setCache(cacheKey, results, finalScroll);
      }
    };
  }, [stage, results, cacheKey, setCache]);

  // Garantir que o stream seja atribuído quando mudar para câmera
  useEffect(() => {
    if (stage === "camera" && streamRef.current && videoRef.current) {
      console.log("Atribuindo stream ao vídeo no useEffect");
      videoRef.current.srcObject = streamRef.current;
      videoRef.current.play().catch((err) => {
        console.error("Erro ao reproduzir vídeo:", err);
      });
    }
  }, [stage]);

  const extractErrorMessage = (error: any) => {
    return (
      error?.response?.data?.detail ||
      error?.response?.data?.message ||
      error?.message ||
      "Não foi possível concluir a operação. Tente novamente."
    );
  };

  const getCameraUnavailableMessage = () => {
    const isSecure = typeof window !== "undefined" && window.location?.protocol === "https:";
    if (!isSecure) {
      return "A câmera só funciona em conexão segura (HTTPS). Acesse o app pelo link com cadeado ou use a mesma rede em modo seguro.";
    }
    return "Câmera não disponível neste navegador ou dispositivo. Tente abrir no Chrome ou Safari (não use navegador dentro de rede social ou app de mensagem).";
  };

  const requestCamera = async () => {
    setIsRequestingCamera(true);
    setCameraError(null);

    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      console.error("[PhotoAI/Camera] navigator.mediaDevices.getUserMedia não disponível", {
        hasNavigator: typeof navigator !== "undefined",
        hasMediaDevices: typeof navigator?.mediaDevices !== "undefined",
        protocol: typeof window !== "undefined" ? window.location?.protocol : null,
      });
      const message = getCameraUnavailableMessage();
      setCameraError(message);
      showToast(message, "error");
      setIsRequestingCamera(false);
      return;
    }

    try {
      console.log("[PhotoAI/Camera] Solicitando permissão da câmera...");
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } },
      });
      console.log("[PhotoAI/Camera] Câmera permitida. Stream:", stream.id);
      streamRef.current = stream;
      setStage("camera");

      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          // play() pode rejeitar no primeiro momento (autoplay policy / vídeo ainda não pronto).
          // Não mostrar erro aqui: o vídeo costuma iniciar no onLoadedMetadata ou sozinho.
          videoRef.current.play().catch((err) => {
            console.warn("[PhotoAI/Camera] play() rejeitou (pode ser temporário):", err);
          });
        }
      }, 100);
    } catch (err: unknown) {
      const e = err as { name?: string; message?: string };
      console.error("[PhotoAI/Camera] Erro getUserMedia:", e?.name, e?.message, err);

      const isMediaDevicesError =
        e?.message?.includes("navigator.mediaDevices") ||
        e?.message?.includes("getUserMedia") ||
        e?.message?.includes("undefined is not an object");

      const message = isMediaDevicesError
        ? getCameraUnavailableMessage()
        : `Não foi possível acessar a câmera. ${e?.message?.includes("Permission") ? "Permita o acesso à câmera nas configurações do navegador." : "Tente novamente ou use outro navegador (Chrome/Safari)."}`;

      setCameraError(message);
      showToast(message, "error");
    } finally {
      setIsRequestingCamera(false);
    }
  };

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
  };

  const capturePhoto = async () => {
    if (!videoRef.current) return;
    const video = videoRef.current;

    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    return new Promise<File | null>((resolve) => {
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            resolve(null);
            return;
          }
          const file = new File([blob], "capture.jpg", { type: "image/jpeg" });
          resolve(file);
        },
        "image/jpeg",
        0.9
      );
    });
  };

  const handleSearch = async () => {
    // Inicia a contagem regressiva
    setCountdown(3);
    
    // Contagem regressiva: 3, 2, 1
    let currentCount = 3;
    const countdownInterval = setInterval(() => {
      currentCount -= 1;
      if (currentCount > 0) {
        setCountdown(currentCount);
      } else {
        clearInterval(countdownInterval);
        setCountdown(null);
        // Inicia a busca após a contagem
        performSearch();
      }
    }, 1000);
  };

  const performSearch = async () => {
    setIsUploading(true);
    setSearchMessage(null);
    
    try {
      const file = await capturePhoto();
      if (!file) {
        const message = "Não foi possível capturar a foto. Tente novamente.";
        setSearchMessage(message);
        showToast(message, "error");
        setIsUploading(false);
        return;
      }

      const response = await searchFace(file, String(eventId), eventId);
      console.log("Resposta completa da API:", response);
      console.log("Matches:", response.matches);

      const imagesFromApi: SearchResult[] =
        response.images?.map((url: string) => ({ url })) ||
        response.matches
          ?.map((m: any) => {
            console.log("Processando match:", m);
            return {
              url: m.image_url || m.url || m.image || "",
              thumbUrl: m.thumbnail_url || undefined,
              similarity: m.similarity,
              label: m.name || m.external_image_id,
              mediaType: (m.media_type === "video" ? "video" : "image") as "image" | "video",
            };
          })
          .filter((r: SearchResult) => {
            console.log("Resultado após filtro:", r);
            return r.url;
          }) ||
        [];

      console.log("Imagens finais para exibir:", imagesFromApi);
      setResults(imagesFromApi);
      setSearchMessage(response.message || null);
      if (response.message) {
        showToast(response.message, "info");
      }
      setStage("results");
    } catch (error: any) {
      const message = extractErrorMessage(error);
      setSearchMessage(message);
      showToast(message, "error");
    } finally {
      stopCamera();
      setIsUploading(false);
    }
  };

  const primaryBtnSx = {
    background: "#ffffff",
    color: "#111111",
    borderRadius: 2,
    minHeight: 52,
    fontSize: 16,
    fontWeight: 600,
    textTransform: "none" as const,
    boxShadow: "none",
    "&:hover": { background: "#e8e8e8", boxShadow: "none" },
    "&.Mui-disabled": { background: "rgba(255,255,255,0.16)", color: "rgba(255,255,255,0.6)" },
  };

  const secondaryBtnSx = {
    color: "#ffffff",
    borderColor: "rgba(255,255,255,0.28)",
    borderRadius: 2,
    minHeight: 40,
    fontWeight: 600,
    textTransform: "none" as const,
    "&:hover": { borderColor: "#ffffff", background: "rgba(255,255,255,0.06)" },
  };

  const noticeSx = {
    width: "100%",
    p: 1.5,
    borderRadius: 2,
    background: "rgba(255,255,255,0.08)",
    border: "1px solid rgba(255,255,255,0.16)",
    color: "#ffffff",
    fontSize: 14,
    lineHeight: 1.45,
    textAlign: "center" as const,
  };

  const renderIntro = () => (
    <Box
      sx={{
        minHeight: "70vh",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 4,
        px: 3,
        py: 4,
        maxWidth: 440,
        mx: "auto",
        textAlign: "center",
      }}
    >
      <Box
        sx={{
          width: 96,
          height: 96,
          borderRadius: "50%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          color: "#ffffff",
          background: "rgba(255,255,255,0.06)",
          border: "1px solid rgba(255,255,255,0.2)",
        }}
      >
        <CameraAltOutlinedIcon sx={{ fontSize: 40 }} />
      </Box>

      <Stack gap={1}>
        <Typography component="h1" sx={{ color: "#ffffff", fontSize: 26, fontWeight: 700, lineHeight: 1.2 }}>
          Ache suas fotos
        </Typography>
        <Typography sx={{ color: "rgba(255,255,255,0.72)", fontSize: 16, lineHeight: 1.5 }}>
          Uma selfie e encontramos você no evento.
        </Typography>
      </Stack>

      {cameraError && <Box role="alert" sx={noticeSx}>{cameraError}</Box>}

      <Button
        variant="contained"
        fullWidth
        sx={primaryBtnSx}
        onClick={requestCamera}
        disabled={isRequestingCamera}
        startIcon={isRequestingCamera ? undefined : <CameraAltOutlinedIcon />}
      >
        {isRequestingCamera ? <CircularProgress size={22} color="inherit" /> : "Tirar selfie"}
      </Button>
    </Box>
  );

  const renderCamera = () => {
    const busy = countdown !== null || isUploading;
    return (
      <Box
        sx={{
          minHeight: "70vh",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: 3,
          px: 3,
          py: 3,
          maxWidth: 440,
          mx: "auto",
        }}
      >
        <Box
          sx={{
            width: "100%",
            maxWidth: 280,
            aspectRatio: "3 / 4",
            border: "2px solid rgba(255,255,255,0.9)",
            borderRadius: "50%",
            overflow: "hidden",
            background: "#111111",
            position: "relative",
            flexShrink: 0,
          }}
        >
          <video
            ref={videoRef}
            playsInline
            autoPlay
            muted
            onLoadedMetadata={() => {
              if (videoRef.current) {
                videoRef.current.play().catch(() => {});
              }
            }}
            onPlaying={() => {
              // Vídeo realmente iniciou; remove mensagem de erro se foi exibida por engano
              setCameraError(null);
            }}
            style={{
              width: "100%",
              height: "100%",
              objectFit: "cover",
              borderRadius: "50%",
            }}
          />

          {countdown !== null && (
            <Box
              sx={{
                position: "absolute",
                inset: 0,
                backgroundColor: "rgba(0, 0, 0, 0.6)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                zIndex: 10,
              }}
            >
              <Typography sx={{ color: "#ffffff", fontSize: 96, fontWeight: 700, lineHeight: 1 }}>
                {countdown}
              </Typography>
            </Box>
          )}

          {isUploading && countdown === null && (
            <Box
              sx={{
                position: "absolute",
                inset: 0,
                backgroundColor: "rgba(0, 0, 0, 0.6)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                zIndex: 10,
              }}
            >
              <CircularProgress size={56} sx={{ color: "#ffffff" }} />
            </Box>
          )}
        </Box>

        {cameraError ? (
          <Box role="alert" sx={noticeSx}>{cameraError}</Box>
        ) : (
          <Typography sx={{ color: "rgba(255,255,255,0.8)", fontSize: 16, textAlign: "center" }}>
            Centralize o rosto no oval
          </Typography>
        )}

        <Button
          variant="contained"
          fullWidth
          onClick={handleSearch}
          disabled={busy}
          sx={primaryBtnSx}
        >
          {countdown !== null ? "Prepare-se…" : isUploading ? "Buscando…" : "Tirar foto"}
        </Button>
      </Box>
    );
  };

  const handlePhotoClick = (photo: SearchResult) => {
    setSelectedPhoto(photo);
    setCartModalOpen(true);
  };

  const handleDownloadPhoto = async () => {
    if (!selectedPhoto) return;
    try {
      // Preparar parâmetros para o download
      const params: any = { url: selectedPhoto.url };
      
      // Adicionar event_id se disponível
      if (eventId) {
        params.event_id = Number(eventId);
      }
      
      // Adicionar similaridade se disponível
      if (selectedPhoto.similarity !== undefined) {
        params.similarity = `${selectedPhoto.similarity.toFixed(1)}%`;
      }

      const res = await api.get("/photo-ai/download-image", {
        params,
        responseType: "blob",
      });
      const blob = res.data as Blob;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `foto-${Date.now()}.jpg`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast("Foto baixada com sucesso!", "success");
      setCartModalOpen(false);
      setSelectedPhoto(null);
    } catch {
      showToast("Não foi possível baixar a foto. Tente novamente.", "error");
    }
  };

  // Sistema de compra (carrinho) desativado por enquanto
  // const handleCartClick = () => {
  //   if (cart.length > 0) {
  //     router.push(`/pages/user/roulette/${eventId}`);
  //   }
  // };

  const renderResults = () => (
    <Box
      sx={{
        display: "flex",
        flexDirection: "column",
        gap: 2.5,
        px: 2,
        py: 3,
        maxWidth: 700,
        mx: "auto",
      }}
    >
      <Box display="flex" alignItems="center" justifyContent="space-between" gap={2}>
        <Box>
          <Typography component="h1" sx={{ color: "#ffffff", fontSize: 22, fontWeight: 700, lineHeight: 1.2 }}>
            Suas fotos
          </Typography>
          {results.length > 0 && (
            <Typography sx={{ color: "rgba(255,255,255,0.65)", fontSize: 14, mt: 0.25 }}>
              {results.length} {results.length === 1 ? "encontrada" : "encontradas"}
            </Typography>
          )}
        </Box>
        <Button
          variant="outlined"
          sx={secondaryBtnSx}
          onClick={() => {
            setResults([]);
            setSearchMessage(null);
            setStage("intro");
          }}
        >
          Nova busca
        </Button>
      </Box>

      {results.length === 0 ? (
        <Stack alignItems="center" gap={2} sx={{ py: 8, textAlign: "center" }}>
          <ImageOutlinedIcon sx={{ fontSize: 48, color: "rgba(255,255,255,0.5)" }} />
          <Typography sx={{ color: "#ffffff", fontSize: 18, fontWeight: 600 }}>
            Nenhuma foto encontrada
          </Typography>
          <Typography sx={{ color: "rgba(255,255,255,0.7)", fontSize: 15, maxWidth: 300 }}>
            {searchMessage || "Tente de novo com mais luz e o rosto de frente."}
          </Typography>
        </Stack>
      ) : (
        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: { xs: "repeat(2, 1fr)", md: "repeat(3, 1fr)" },
            gap: 1.5,
          }}
        >
          {results.map((item, idx) => (
            <Box
              key={idx}
              component="button"
              type="button"
              onClick={() => handlePhotoClick(item)}
              aria-label={item.label || `Abrir foto ${idx + 1}`}
              sx={{
                p: 0,
                border: "1px solid rgba(255,255,255,0.1)",
                borderRadius: 2,
                overflow: "hidden",
                background: "#161616",
                cursor: "pointer",
                display: "block",
                transition: "border-color 0.2s",
                "&:hover": { borderColor: "rgba(255,255,255,0.4)" },
                "&:focus-visible": { outline: "2px solid #ffffff", outlineOffset: 2 },
              }}
            >
              {item.mediaType === "video" ? (
                <video
                  src={item.url}
                  muted
                  playsInline
                  style={{
                    width: "100%",
                    display: "block",
                    aspectRatio: "3 / 4",
                    objectFit: "cover",
                    background: "#000",
                  }}
                />
              ) : (
                <img
                  src={item.thumbUrl || item.url}
                  alt={item.label || `Foto ${idx + 1}`}
                  loading="lazy"
                  decoding="async"
                  style={{
                    width: "100%",
                    display: "block",
                    aspectRatio: "3 / 4",
                    objectFit: "cover",
                  }}
                />
              )}
            </Box>
          ))}
        </Box>
      )}
    </Box>
  );

  return (
    <>
      {stage === "camera" && renderCamera()}
      {stage === "results" && renderResults()}
      {stage === "intro" && renderIntro()}

      {/* Modal da foto: visualizar e baixar */}
      <Dialog
        open={cartModalOpen}
        onClose={() => {
          setCartModalOpen(false);
          setSelectedPhoto(null);
        }}
        maxWidth="xs"
        fullWidth
        slotProps={{
          root: { sx: { zIndex: 1600 } },
        }}
        PaperProps={{
          sx: {
            backgroundColor: "#161616",
            color: "#fff",
            borderRadius: 3,
            border: "1px solid rgba(255,255,255,0.12)",
          },
        }}
      >
        <DialogContent sx={{ p: 0 }}>
          {selectedPhoto &&
            (selectedPhoto.mediaType === "video" ? (
              <video
                src={selectedPhoto.url}
                controls
                playsInline
                style={{
                  width: "100%",
                  display: "block",
                  maxHeight: "70vh",
                  objectFit: "contain",
                  background: "#000",
                }}
              />
            ) : (
              <img
                src={selectedPhoto.url}
                alt={selectedPhoto.label || "Foto selecionada"}
                style={{
                  width: "100%",
                  display: "block",
                  maxHeight: "70vh",
                  objectFit: "contain",
                  background: "#000",
                }}
              />
            ))}
        </DialogContent>

        <DialogActions sx={{ p: 2, gap: 1.5 }}>
          <Button
            variant="outlined"
            onClick={() => {
              setCartModalOpen(false);
              setSelectedPhoto(null);
            }}
            sx={{ ...secondaryBtnSx, flex: 1, minHeight: 48 }}
          >
            Fechar
          </Button>
          <Button
            onClick={handleDownloadPhoto}
            variant="contained"
            startIcon={<DownloadIcon />}
            sx={{ ...primaryBtnSx, flex: 1, minHeight: 48 }}
          >
            Baixar
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}

// Next.js nao aceita props customizadas em page.tsx; este componente tambem e
// importado por components/home/PhotoAI.tsx (que passa eventId), entao so o tipo do export muda.
export default PhotoAIPage as unknown as () => React.JSX.Element;
