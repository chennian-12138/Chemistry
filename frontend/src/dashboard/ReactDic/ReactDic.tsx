"use client";

import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/src/i18n/language-provider";
import KeywordSearch from "./keywordSearch";
import MolSearch from "./MolSearch";
import ReactionCard from "./ReactCard";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { BookSearch, Search, Dna } from "lucide-react";
import { searchReactDicKeyword, searchReactDicStructure } from "@/lib/api";
import { useRouter } from "next/navigation";
import { useReactDicStore } from "@/store/reactdic-store";

export default function ReactDic() {
  const router = useRouter();
  const { t } = useI18n();
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState("");
  const searchRequest = useRef<AbortController | null>(null);
  useEffect(() => () => searchRequest.current?.abort(), []);

  // Zustand Store variables
  const {
    activeTab,
    setActiveTab,
    searchResults,
    setSearchResults,
    hasSearched,
    setHasSearched,
    searchKeyword,
    setSearchKeyword,
    setSearchMolBlocks,
  } = useReactDicStore();

  const runSearch = async (input: string | string[]) => {
    searchRequest.current?.abort();
    const request = new AbortController();
    searchRequest.current = request;
    setSearchError("");
    setIsSearching(true);

    try {
      const response = typeof input === "string"
        ? await searchReactDicKeyword(input, request.signal)
        : await searchReactDicStructure(input, request.signal);
      if (request.signal.aborted) return;
      if (!response.success || !Array.isArray(response.data)) {
        setSearchError(typeof input !== "string" && typeof response.error === "string" && response.error
          ? response.error : t("result.error"));
        return;
      }
      setSearchResults(response.data);
      setHasSearched(true);
    } catch {
      if (!request.signal.aborted) setSearchError(t("result.error"));
    } finally {
      if (searchRequest.current === request) {
        searchRequest.current = null;
        setIsSearching(false);
      }
    }
  };

  return (
    <div className="flex-1 w-full space-y-6 pt-6 pb-12 px-4 md:px-8">
      {/* Header section */}
      <div className="flex flex-col space-y-2 mb-8 animate-in fade-in duration-700">
        <h1 className="text-3xl font-bold tracking-tight flex items-center gap-2">
          <BookSearch className="w-8 h-8 text-primary" />
          {t("nav.reactionSearch")}
        </h1>

      </div>

      {/* Main Search Tabs */}
      <div className="mb-8 w-full">
        <Tabs
          value={activeTab}
          onValueChange={(tab) => {
            searchRequest.current?.abort();
            searchRequest.current = null;
            setIsSearching(false);
            setSearchError("");
            setActiveTab(tab);
          }}
          className="w-full"
        >
          <TabsList className="grid w-full max-w-[400px] grid-cols-2 mx-auto mb-8">
            <TabsTrigger value="keyword" className="flex items-center gap-2">
              <Search className="w-4 h-4" />
              {t("search.title")}
            </TabsTrigger>
            <TabsTrigger value="structure" className="flex items-center gap-2">
              <Dna className="w-4 h-4" />
              {t("structure.title")}
            </TabsTrigger>
          </TabsList>

          <div className="min-h-[300px]">
            <TabsContent value="keyword" className="mt-0 outline-none">
              <KeywordSearch
                onSearch={(term) => {
                  setSearchKeyword(term);
                  void runSearch(term);
                }}
                isLoading={isSearching}
                initialKeyword={searchKeyword}
              />
            </TabsContent>

            <TabsContent value="structure" className="mt-0 outline-none">
              <MolSearch
                onSearch={(blocks) => {
                  setSearchMolBlocks(blocks);
                  void runSearch(blocks);
                }}
                isLoading={isSearching}
              />
            </TabsContent>
          </div>
        </Tabs>
      </div>

      {isSearching ? (
        // Loading skeletons
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="flex flex-col h-[420px] rounded-xl border bg-card text-card-foreground shadow space-y-4 p-4 animate-pulse"
            >
              <div className="h-6 bg-muted rounded w-3/4"></div>
              <div className="h-56 bg-muted rounded w-full"></div>
              <div className="h-4 bg-muted rounded w-full"></div>
              <div className="h-4 bg-muted rounded w-5/6"></div>
            </div>
          ))}
        </div>
      ) : searchError ? (
        <p role="alert" className="rounded-md border bg-muted/30 p-4 text-sm text-muted-foreground">
          {searchError}
        </p>
      ) : hasSearched ? (
        <div className="space-y-4 animate-in fade-in slide-in-from-bottom-4 duration-500">
          <div className="flex items-center justify-between">
            <h2 className="text-2xl font-semibold tracking-tight">
              {t("result.title")}
            </h2>
          </div>
          {searchResults.length === 0 ? (
            // No Results Found State
            <div className="flex flex-col items-center justify-center py-16 text-center bg-muted/20 rounded-xl border border-dashed border-muted-foreground/20">
              <div className="bg-background p-4 rounded-full mb-4 shadow-sm ring-1 ring-border/50">
                <Search className="w-8 h-8 text-muted-foreground/60" />
              </div>
              <h3 className="text-lg font-medium text-foreground">
                {t("result.empty")}
              </h3>
              <p className="text-muted-foreground text-sm max-w-sm mt-2">
                {t("result.emptyHint")}
              </p>
            </div>
          ) : (
            // Results Grid
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
              {searchResults.map((reaction) => (
                <ReactionCard
                  key={reaction.id}
                  data={reaction}
                  onClick={() => {
                    router.push(`/dashboard/reactdic/${reaction.id}`);
                  }}
                />
              ))}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
